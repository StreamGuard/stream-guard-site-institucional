document.addEventListener('DOMContentLoaded', () => {
    'use strict';

    const cores = { CPU: '#2de2c0', RAM: '#b095fc', Disco: '#66a8ff' };
    const nomesComponentes = { CPU: 'CPU', RAM: 'Memória RAM', Disco: 'Disco' };
    const limiteReferenciaPerdaPacotes = 5;
    const charts = { horarios: null, disco: null, rede: null };
    // Converte três minutos para milissegundos, unidade esperada por setInterval.
    const intervaloAtualizacaoMs = 3 * 60 * 1000;
    let dados = null;
    let carregando = false;
    let filtroSaude = 'todos';
    let buscaServidor = '';
    let servidorSelecionadoId = null;

    const escapar = texto => String(texto ?? '').replace(/[&<>"']/g, caractere => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[caractere]));

    const numeroPt = valor => Number(valor).toLocaleString('pt-BR', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1
    });

    function dataLocal(valor) {
        if (!valor) return null;
        const data = new Date(`${String(valor).replace(' ', 'T')}-03:00`);
        return Number.isNaN(data.getTime()) ? null : data;
    }

    function dataHora(valor) {
        const data = dataLocal(valor);
        return data ? data.toLocaleString('pt-BR', {
            timeZone: 'America/Sao_Paulo',
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit'
        }) : 'sem amostra';
    }

    function dataCurta(valor) {
        const data = dataLocal(valor);
        return data ? data.toLocaleDateString('pt-BR', {
            timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit'
        }) : '—';
    }

    function destruirChart(chave) {
        if (charts[chave]) {
            charts[chave].destroy();
            charts[chave] = null;
        }
    }

    function plotarGrafico(chave, canvasId, configuracao) {
        charts[chave] = new Chart(document.getElementById(canvasId), configuracao);
    }

    function atualizarGrafico(chave, dadosGrafico, opcoes) {
        const grafico = charts[chave];
        grafico.data.labels = dadosGrafico.labels;
        grafico.data.datasets = dadosGrafico.datasets;
        grafico.options = opcoes;
        grafico.update();
    }

    function exibirGrafico(chave, canvasId, configuracao) {
        if (charts[chave]) {
            atualizarGrafico(chave, configuracao.data, configuracao.options);
            return;
        }

        plotarGrafico(chave, canvasId, configuracao);
    }

    function mostrarEstadoGrafico(canvasId, vazioId, mensagem) {
        const canvas = document.getElementById(canvasId);
        const vazio = document.getElementById(vazioId);
        canvas.hidden = true;
        vazio.textContent = mensagem;
        vazio.hidden = false;
    }

    function mostrarCanvas(canvasId, vazioId) {
        document.getElementById(canvasId).hidden = false;
        document.getElementById(vazioId).hidden = true;
    }

    function temaChart() {
        return {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { intersect: false, mode: 'index' },
            plugins: {
                legend: {
                    labels: {
                        color: '#c5c9dc',
                        usePointStyle: true,
                        boxWidth: 9,
                        padding: 16
                    }
                },
                tooltip: {
                    backgroundColor: '#171727',
                    borderColor: '#3a3a54',
                    borderWidth: 1,
                    titleColor: '#f1f2f8',
                    bodyColor: '#d5d8e5',
                    padding: 11
                }
            },
            scales: {
                x: {
                    grid: { color: '#25253a' },
                    ticks: { color: '#a8adc7', maxRotation: 0 }
                },
                y: {
                    beginAtZero: true,
                    grid: { color: '#2a2a44' },
                    ticks: { color: '#a8adc7' },
                    title: { display: true, text: '%', color: '#a8adc7' }
                }
            }
        };
    }

    function empresaSelecionadaRoot() {
        try {
            const valor = JSON.parse(localStorage.getItem('streamguard:empresa-selecionada'));

            // Formato atual: { id, nome }. Formato antigo: apenas o ID numérico.
            const id = valor && typeof valor === 'object' ? Number(valor.id) : Number(valor);

            return Number.isSafeInteger(id) && id > 0 ? id : null;
        } catch (erro) {
            return null;
        }
    }

    async function carregar() {
        if (carregando) return;
        carregando = true;
        document.getElementById('estadoAtualizacao').textContent = 'Consultando dados…';

        try {
            const parametros = new URLSearchParams();
            const usuarioId = Number(sessionStorage.getItem('ID_USUARIO'));
            if (!Number.isSafeInteger(usuarioId) || usuarioId <= 0) {
                throw new Error('Não encontrei o ID de usuário da conta. Entre novamente para consultar os dados.');
            }
            parametros.set('usuarioId', usuarioId);

            if (String(window.SG?.perfil).toLowerCase() === 'root') {
                const empresaId = empresaSelecionadaRoot();
                if (!empresaId) throw new Error('Selecione uma empresa no painel administrativo antes de abrir esta dashboard.');
                parametros.set('empresaId', empresaId);
            }

            const sufixo = parametros.size ? `?${parametros.toString()}` : '';
            // Consulta o endpoint da dashboard e pede que o navegador não reutilize uma resposta em cache.
            const resposta = await fetch(`/dashboard-geral${sufixo}`, {
                headers: { Accept: 'application/json' },
                cache: 'no-store'
            });

            const corpo = await resposta.json();
            if (!resposta.ok) throw new Error(corpo.mensagem || 'Não foi possível carregar os dados.');

            dados = corpo;
            if (servidorSelecionadoId !== null && !dados.servidores.some(servidor => String(servidor.id) === String(servidorSelecionadoId))) {
                servidorSelecionadoId = null;
                filtroSaude = 'todos';
            }
            window.SG?.usuario && (window.SG.usuario.empresa = corpo.empresa.nome);
            window.SG?.definirEmpresaNoTopo?.(corpo.empresa.nome);
            document.getElementById('empresaAtual').textContent = corpo.empresa.nome;
            preencherContexto();
            render();
            const horarioConsulta = new Date().toLocaleTimeString('pt-BR', {
                hour: '2-digit', minute: '2-digit'
            });
            document.getElementById('estadoAtualizacao').textContent = `Consulta às ${horarioConsulta}`;
        } catch (erro) {
            dados = null;
            document.getElementById('empresaAtual').textContent = 'Empresa não carregada';
            document.getElementById('escopo').textContent = '';
            document.getElementById('resumoOperacional').innerHTML = '';
            document.getElementById('graficosUtilizacao').innerHTML = `<p class="grafico-vazio">${escapar(erro.message)}</p>`;
            document.getElementById('graficosRede').innerHTML = `<p class="grafico-vazio">${escapar(erro.message)}</p>`;
            document.getElementById('servidoresAtuais').innerHTML = `<p class="grafico-vazio">${escapar(erro.message)}</p>`;
            document.getElementById('estadoAtualizacao').textContent = 'Falha na consulta';
            render();
        } finally {
            carregando = false;
        }
    }

    function preencherContexto() {
        if (!dados) return;
        const inicio = new Date(`${dados.periodoSemana.inicio}T00:00:00-03:00`);
        const fim = new Date(`${dados.periodoSemana.fim}T00:00:00-03:00`);
        const periodo = `${inicio.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}–${fim.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
        const ultima = dados.ultimaAmostra ? ` · dados disponíveis até ${dataHora(dados.ultimaAmostra)}` : ' · sem medições disponíveis';
        document.getElementById('escopo').textContent = `Semana ${periodo}${ultima}`;
        document.getElementById('tagPeriodo').textContent = dados.ultimaAmostra ? `Dados até ${dataHora(dados.ultimaAmostra)}` : 'Sem medições disponíveis';
    }

    function ordenarServidoresPorMedia() {
        if (!dados) return [];
        return [...dados.servidores].map(servidor => {
            const medias = ['CPU', 'RAM', 'Disco']
                .map(tipo => servidor.componentes[tipo]?.media)
                .filter(Number.isFinite);
            const mediaRecente = medias.length
                ? medias.reduce((total, media) => total + media, 0) / medias.length
                : null;
            return { servidor, mediaRecente };
        }).sort((a, b) => {
            if (a.mediaRecente === null) return b.mediaRecente === null ? a.servidor.nome.localeCompare(b.servidor.nome, 'pt-BR') : 1;
            if (b.mediaRecente === null) return -1;
            return b.mediaRecente - a.mediaRecente || a.servidor.nome.localeCompare(b.servidor.nome, 'pt-BR');
        });
    }

    function servidoresVisiveisPorMedia() {
        const servidores = ordenarServidoresPorMedia().map(item => item.servidor);
        if (servidorSelecionadoId === null) return servidores;
        return servidores.filter(servidor => String(servidor.id) === String(servidorSelecionadoId));
    }

    function prepararCartoesDesempenho() {
        const container = document.getElementById('graficosUtilizacao');
        const ordenados = ordenarServidoresPorMedia().filter(({ servidor }) =>
            servidorSelecionadoId === null || String(servidor.id) === String(servidorSelecionadoId)
        );
        // Destrói os gráficos antes de trocar seus elementos canvas no DOM.
        Object.keys(charts).filter(chave => chave.startsWith('horarios_') || chave.startsWith('disco_'))
            .forEach(destruirChart);

        if (!ordenados.length) {
            container.innerHTML = '<p class="grafico-vazio">Nenhum servidor disponível para exibir.</p>';
            return [];
        }

        const empresa = escapar(dados.empresa?.nome || 'Empresa não identificada');
        const inicioSemana = new Date(`${dados.periodoSemana.inicio}T00:00:00-03:00`)
            .toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
        const fimSemana = new Date(`${dados.periodoSemana.fim}T00:00:00-03:00`)
            .toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
        container.innerHTML = ordenados.map(({ servidor, mediaRecente }, indice) => `
            <article class="grafico-servidor">
                <header class="grafico-servidor-cabecalho">
                    <div><span class="eyebrow">${servidorSelecionadoId !== null ? 'SERVIDOR SELECIONADO' : indice === 0 ? 'MAIOR MÉDIA RECENTE' : `SERVIDOR ${String(indice + 1).padStart(2, '0')}`}</span><h3>${escapar(servidor.nome)}</h3><p>${empresa} · Média recente dos componentes: ${mediaRecente === null ? 'sem dados' : `${numeroPt(mediaRecente)}%`}</p></div>
                </header>
                <div class="graficos-servidor">
                    <section class="grafico-card">
                        <div class="titulo-grafico"><div><span class="eyebrow">ANÁLISE DE UTILIZAÇÃO</span><h4>Utilização média por faixa horária</h4></div><span class="tag">${nomesComponentes[document.getElementById('componente').value]}</span></div>
                        <div class="grafico-container"><canvas id="graficoHorarios-${servidor.id}" class="grafico" role="img" aria-label="Média de utilização por faixa horária no servidor ${escapar(servidor.nome)}"></canvas></div>
                        <p id="horariosVazio-${servidor.id}" class="grafico-vazio" hidden></p>
                    </section>
                    <section class="grafico-card">
                        <div class="titulo-grafico"><div><span class="eyebrow">CAPACIDADE DE ARMAZENAMENTO</span><h4>Ocupação do disco por dia</h4><p>Semana ${inicioSemana}–${fimSemana}</p></div></div>
                        <div class="legenda"><span><i class="disco"></i>Ocupação diária</span><span><i class="limite"></i>Limite ${numeroPt(Number.isFinite(servidor.limites.Disco?.maximo) ? servidor.limites.Disco.maximo : 90)}%</span></div>
                        <div class="grafico-container"><canvas id="graficoDisco-${servidor.id}" class="grafico" role="img" aria-label="Ocupação do disco por dia no servidor ${escapar(servidor.nome)}"></canvas></div>
                        <p id="discoVazio-${servidor.id}" class="grafico-vazio" hidden></p>
                    </section>
                </div>
            </article>`).join('');
        return ordenados.map(item => item.servidor);
    }

    function avaliarComponente(metrica) {
        if (!metrica || !Number.isFinite(metrica.media)) return 'sem-dados';
        if (!Number.isFinite(metrica.limite)) return 'sem-limite';
        if (metrica.amostras > 1 && Number.isFinite(metrica.minimo) && metrica.minimo >= metrica.limite) return 'elevado';
        if ((metrica.maximo ?? metrica.media) >= metrica.limite) return 'pico';
        return 'normal';
    }

    function mostrarResumo() {
        if (!dados) return;
        const servidorSelecionado = servidorSelecionadoId === null
            ? null
            : dados.servidores.find(servidor => String(servidor.id) === String(servidorSelecionadoId));

        if (servidorSelecionado) {
            const estado = estadoDoServidor(servidorSelecionado);
            const status = {
                critico: 'Crítico',
                pico: 'Pico detectado',
                normal: 'Saudável',
                'sem-dados': 'Sem dados suficientes',
                'sem-medicoes': 'Sem medições'
            }[estado];
            document.getElementById('resumoOperacional').innerHTML = `
                <section class="servidor-selecionado-resumo ${estado}" role="status">
                    <div>
                        <span>${escapar(dados.empresa?.nome || 'Empresa')}</span>
                        <strong>${escapar(servidorSelecionado.nome)}</strong>
                        <small>Estado atual: ${status}</small>
                    </div>
                    <button id="voltarServidores" type="button">Voltar aos servidores</button>
                </section>`;
            document.getElementById('voltarServidores').addEventListener('click', () => {
                servidorSelecionadoId = null;
                render();
            });
            return;
        }

        const servidoresMonitorados = dados.servidores.filter(servidor => !servidorSemMedicoes(servidor));
        const servidoresAlertaMonitorados = servidoresMonitorados.filter(servidor => ['critico', 'pico'].includes(estadoDoServidor(servidor)));
        let maiorPressao = null;

        for (const servidor of dados.servidores) {
            for (const tipo of ['CPU', 'RAM', 'Disco']) {
                const limite = servidor.limites[tipo]?.maximo;
                const metrica = servidor.componentes[tipo];
                const estado = avaliarComponente(metrica);
                if (!['normal', 'pico', 'elevado'].includes(estado)) continue;
                const pressao = limite === 0 ? Infinity : metrica.media / limite;
                if (!maiorPressao || pressao > maiorPressao.pressao) maiorPressao = { servidor, tipo, metrica, pressao, estado };

            }
        }

        const totalServidores = dados.servidores.length;
        const temAlertas = servidoresAlertaMonitorados.length > 0;
        document.getElementById('resumoOperacional').innerHTML = `
            <article class="kpi-saude kpi-alerta ${temAlertas ? '' : 'sem-alertas'}">
                <span>Servidores em alerta</span><strong>${servidoresAlertaMonitorados.length}/${servidoresMonitorados.length}</strong>
            </article>
            <article class="kpi-saude ${maiorPressao && maiorPressao.estado !== 'normal' ? 'estado-critico' : ''}">
                <span title="Maior relação entre uso médio e limite configurado">Recurso mais pressionado</span>
                <strong>${maiorPressao ? `${numeroPt(maiorPressao.metrica.media)}%` : '—'}</strong>
                <small>${maiorPressao ? `${nomesComponentes[maiorPressao.tipo]} · ${escapar(maiorPressao.servidor.nome)} · limite ${numeroPt(maiorPressao.metrica.limite)}%` : 'Aguardando medições recentes e limites'}</small>
            </article>`;

    }

    function estadoDoServidor(servidor) {
        if (servidorSemMedicoes(servidor)) return 'sem-medicoes';
        const estados = ['CPU', 'RAM', 'Disco'].map(tipo => avaliarComponente(servidor.componentes[tipo]));
        if (estados.includes('elevado')) return 'critico';
        if (estados.includes('pico')) return 'pico';
        if (perdaPacotesRecente(servidor)?.estado === 'pico') return 'pico';
        if (estados.every(estado => estado === 'normal')) return 'normal';
        return 'sem-dados';
    }

    function servidorSemMedicoes(servidor) {
        return !['CPU', 'RAM', 'Disco'].some(tipo => Number.isFinite(servidor.componentes[tipo]?.media));
    }

    function normalizarNomeServidor(nome) {
        // Permite pesquisar sem diferenciar maiúsculas e acentos.
        return String(nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    }

    function perdaPacotesRecente(servidor) {
        const amostras = (dados?.rede || []).filter(amostra =>
            Number(amostra.servidorId) === Number(servidor.id) &&
            ((amostra.perdaPacotesMaxima !== null && amostra.perdaPacotesMaxima !== undefined && Number.isFinite(Number(amostra.perdaPacotesMaxima))) ||
                (amostra.perdaPacotes !== null && amostra.perdaPacotes !== undefined && Number.isFinite(Number(amostra.perdaPacotes)))
            )
        );
        if (!amostras.length) return null;

        const maisRecente = amostras.reduce((atual, amostra) =>
            !atual || amostra.inicio > atual.inicio ? amostra : atual, null);
        const valor = maisRecente.perdaPacotesMaxima !== null && maisRecente.perdaPacotesMaxima !== undefined && Number.isFinite(Number(maisRecente.perdaPacotesMaxima))
            ? Number(maisRecente.perdaPacotesMaxima)
            : Number(maisRecente.perdaPacotes);
        const limiteConfigurado = servidor.limites.PerdaPacotes?.maximo;
        const limite = Number.isFinite(limiteConfigurado) ? limiteConfigurado : limiteReferenciaPerdaPacotes;
        const estado = valor >= limite ? 'pico' : 'normal';

        return { valor, limite, limiteConfigurado: Number.isFinite(limiteConfigurado), estado };
    }

    function renderizarServidores() {
        if (!dados) return;
        document.getElementById('filtroEstadoServidor').value = filtroSaude;
        document.getElementById('controlesServidores').hidden = servidorSelecionadoId !== null;
        const prioridade = { critico: 0, pico: 1, 'sem-dados': 2, 'sem-medicoes': 3, normal: 4 };
        const servidoresOrdenados = [...dados.servidores].sort((a, b) =>
            prioridade[estadoDoServidor(a)] - prioridade[estadoDoServidor(b)] || a.nome.localeCompare(b.nome, 'pt-BR')
        );
        const filtrados = servidoresOrdenados.filter(servidor => {
            if (servidorSelecionadoId !== null) {
                return String(servidor.id) === String(servidorSelecionadoId);
            }
            if (!normalizarNomeServidor(servidor.nome).includes(normalizarNomeServidor(buscaServidor))) return false;
            const estado = estadoDoServidor(servidor);
            if (estado === 'sem-medicoes' && filtroSaude !== 'sem-medicoes') return false;
            if (filtroSaude === 'alerta') return ['critico', 'pico'].includes(estado);
            if (filtroSaude === 'saudavel') return estado === 'normal';
            if (filtroSaude === 'sem-medicoes') return estado === 'sem-medicoes';
            return true;
        });
        document.getElementById('servidoresAtuais').innerHTML = filtrados.map(servidor => {
            const estado = estadoDoServidor(servidor);
            const componentes = ['CPU', 'RAM', 'Disco'].map(tipo => {
                const metrica = servidor.componentes[tipo];
                const avaliacao = avaliarComponente(metrica);
                const limite = metrica?.limite ?? servidor.limites[tipo]?.maximo;
                const detalhe = metrica
                    ? `Média do intervalo ${numeroPt(metrica.media)}% · medição ${dataHora(metrica.ultimaAmostra || metrica.inicio)}`
                    : 'Aguardando coleta';
                return `<div class="indicador-componente ${avaliacao}" title="${escapar(detalhe)}">
                    <div class="componente-cabecalho"><span>${nomesComponentes[tipo]}</span></div>
                    <strong>${metrica ? `${numeroPt(metrica.media)}%` : '—'}</strong>
                    <progress max="100" value="${metrica ? Math.max(0, Math.min(100, metrica.media)) : 0}" aria-label="Uso médio ${nomesComponentes[tipo]}"></progress>
                    <small>${Number.isFinite(limite) ? `Limite ${numeroPt(limite)}%` : 'Limite não configurado'}</small>
                </div>`;
            }).join('');
            const perdaPacotes = perdaPacotesRecente(servidor);
            const indicadorPerda = perdaPacotes
                ? `<div class="indicador-componente ${perdaPacotes.estado}">
                    <div class="componente-cabecalho"><span>Perda de pacotes</span></div>
                    <strong>${numeroPt(perdaPacotes.valor)}%</strong>
                    <small>${perdaPacotes.limiteConfigurado ? `Limite ${numeroPt(perdaPacotes.limite)}%` : `Referência ${numeroPt(perdaPacotes.limite)}%`}</small>
                </div>`
                : '';
            return `<article class="servidor-atual ${estado}" id="servidor-saude-${servidor.id}" data-servidor-id="${servidor.id}" role="button" tabindex="0" aria-label="Abrir monitoramento, desempenho e rede de ${escapar(servidor.nome)}">
                <div class="servidor-identidade">
                    <div><span class="servidor-plataforma">${escapar(dados.empresa?.nome || '')}</span><strong>${escapar(servidor.nome)}</strong></div>
                </div>
                <div class="componentes-atuais">${componentes}${indicadorPerda}</div>
            </article>`;
        }).join('') || `<p class="sem-dados">${dados.servidores.length ? 'Nenhum servidor encontrado com os filtros selecionados.' : 'Nenhum servidor cadastrado nesta empresa.'}</p>`;
    }

    const marcadoresPerda = {
        id: 'marcadoresPerda',
        beforeDatasetsDraw(grafico) {
            const { ctx, chartArea, scales } = grafico;
            if (!chartArea) return;
            ctx.save();
            ctx.beginPath();
            ctx.rect(chartArea.left, chartArea.top, chartArea.width, chartArea.height);
            ctx.clip();
            for (let indice = 0; indice < grafico.data.datasets.length; indice++) {
                const serie = grafico.data.datasets[indice];
                if (!serie.marcarPerdas || !grafico.isDatasetVisible(indice)) continue;
                for (const perda of serie.perdas) {
                    if (!(perda.valor > 0)) continue;
                    const x = scales.x.getPixelForValue(perda.horario);
                    ctx.fillStyle = 'rgba(255, 73, 100, 0.18)';
                    ctx.fillRect(x - 5, chartArea.top, 10, chartArea.height);
                    ctx.fillStyle = '#ff5e73';
                    ctx.fillRect(x - 1, chartArea.top, 2, chartArea.height);
                }
            }
            ctx.restore();
        }
    };

    function servidoresRedeOrdenados() {
        const servidores = servidorSelecionadoId === null
            ? dados.servidoresRede || dados.servidores
            : dados.servidores.filter(servidor => String(servidor.id) === String(servidorSelecionadoId));
        return servidores.map(servidor => {
            const amostras = (dados.rede || []).filter(amostra =>
                amostra.servidorId === servidor.id && Number.isFinite(amostra.perdaPacotes) && dataLocal(amostra.inicio)
            );
            const maiorPerda = amostras.length
                ? Math.max(...amostras.map(amostra => amostra.perdaPacotesMaxima ?? amostra.perdaPacotes))
                : null;
            return { servidor, amostras, maiorPerda };
        }).sort((a, b) => {
            if (a.maiorPerda === null) return b.maiorPerda === null ? a.servidor.nome.localeCompare(b.servidor.nome, 'pt-BR') : 1;
            if (b.maiorPerda === null) return -1;
            return b.maiorPerda - a.maiorPerda || a.servidor.nome.localeCompare(b.servidor.nome, 'pt-BR');
        });
    }

    function renderizarRede() {
        if (!dados) return;

        const container = document.getElementById('graficosRede');
        Object.keys(charts).filter(chave => chave.startsWith('rede_')).forEach(destruirChart);
        const servidores = servidoresRedeOrdenados();
        const empresa = escapar(dados.empresa?.nome || 'Empresa não identificada');

        if (!servidores.length) {
            container.innerHTML = '<p class="grafico-vazio">Nenhum servidor com monitoramento de rede configurado.</p>';
            return;
        }

        container.innerHTML = servidores.map(({ servidor, maiorPerda }, indice) => `
            <article class="grafico-rede-servidor">
                <header class="titulo-grafico">
                    <div><span class="servidor-plataforma">${empresa}</span><h4>${escapar(servidor.nome)}</h4><p>${maiorPerda === null ? 'Sem medições recentes' : `Maior perda observada: ${numeroPt(maiorPerda)}%`}</p></div>
                    <span class="tag">${maiorPerda === null ? 'Sem dados recentes' : indice === 0 ? 'Maior perda recente' : 'Últimos 30 min'}</span>
                </header>
                <div class="grafico-container grafico-rede-container"><canvas id="graficoRede-${servidor.id}" class="grafico" role="img" aria-label="Perda de pacotes observada no servidor ${escapar(servidor.nome)}"></canvas></div>
                <p id="redeVazio-${servidor.id}" class="grafico-vazio" hidden></p>
            </article>`).join('');

        servidores.forEach(({ servidor, amostras }) => {
            const canvasId = `graficoRede-${servidor.id}`;
            const vazioId = `redeVazio-${servidor.id}`;
            const chave = `rede_${servidor.id}`;
            if (!amostras.length) {
                mostrarEstadoGrafico(canvasId, vazioId, 'Não há medições de perda de pacotes no período exibido.');
                return;
            }

            amostras.sort((a, b) => a.inicio.localeCompare(b.inicio));
            const instantes = [...new Set(amostras.map(amostra => amostra.inicio))].sort();
            const horarios = instantes.map(instante => dataLocal(instante).getTime());
            const porHorario = instantes.map(instante => amostras.find(amostra => amostra.inicio === instante));
            const limite = servidor.limites.PerdaPacotes?.maximo;
            const cincoMinutosMs = 5 * 60 * 1000;
            const datasets = [{
                label: '',
                data: porHorario.map((amostra, indice) => ({
                    x: horarios[indice], y: amostra?.perdaPacotesMaxima ?? amostra?.perdaPacotes ?? null
                })),
                borderColor: '#b095fc',
                backgroundColor: '#b095fc',
                borderWidth: 2,
                pointRadius: 3,
                spanGaps: cincoMinutosMs,
                marcarPerdas: true,
                perdas: porHorario.map((amostra, indice) => ({
                    horario: horarios[indice], valor: amostra?.perdaPacotesMaxima ?? amostra?.perdaPacotes ?? 0
                }))
            }];
            if (Number.isFinite(limite)) {
                datasets.push({
                    label: `Limite ${numeroPt(limite)}%`,
                    data: horarios.map(horario => ({ x: horario, y: limite })),
                    borderColor: '#ff8799',
                    backgroundColor: '#ff8799',
                    borderDash: [6, 4],
                    borderWidth: 1,
                    pointRadius: 0
                });
            }

            const options = temaChart();
            options.scales.x.type = 'linear';
            options.scales.x.ticks.callback = valor => new Date(valor).toLocaleTimeString('pt-BR', {
                timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit'
            });
            options.scales.y.beginAtZero = true;
            options.scales.y.max = 100;
            options.scales.y.title = { display: true, text: '% de perda', color: '#a8adc7' };
            options.plugins.legend.labels.filter = item => item.text !== '';
            options.plugins.tooltip.callbacks = {
                title: itens => itens.length ? dataHora(instantes[itens[0].dataIndex]) : '',
                label: contexto => contexto.dataset.label
                    ? `${contexto.dataset.label}: ${numeroPt(contexto.parsed.y)}%`
                    : `${numeroPt(contexto.parsed.y)}%`
            };
            plotarGrafico(chave, canvasId, {
                type: 'line',
                plugins: [marcadoresPerda],
                data: { datasets },
                options
            });
        });
    }

    function renderizarUtilizacao() {
        const tipo = document.getElementById('componente').value;
        const servidores = servidoresVisiveisPorMedia();
        const nomesFaixas = ['00–06h', '06–12h', '12–18h', '18–24h'];
        servidores.forEach(servidor => {
            const registros = (dados?.utilizacao || []).filter(item => item.servidorId === servidor.id && item.tipo === tipo);
            const valores = nomesFaixas.map((_, faixa) => {
                const linhas = registros.filter(item => item.faixa === faixa);
                const amostras = linhas.reduce((soma, item) => soma + item.amostras, 0);
                return {
                    media: amostras ? linhas.reduce((soma, item) => soma + item.media * item.amostras, 0) / amostras : null,
                    pico: linhas.reduce((pico, item) => item.maximo == null ? pico : Math.max(pico ?? item.maximo, item.maximo), null),
                    amostras
                };
            });
            const canvasId = `graficoHorarios-${servidor.id}`;
            const vazioId = `horariosVazio-${servidor.id}`;
            const chave = `horarios_${servidor.id}`;
            if (!valores.some(valor => valor.media !== null)) {
                mostrarEstadoGrafico(canvasId, vazioId, `Sem medições de ${nomesComponentes[tipo]} nesta semana.`);
                return;
            }

            mostrarCanvas(canvasId, vazioId);
            const options = temaChart();
            options.scales.x.grid.display = false;
            options.scales.x.title = { display: false };
            options.scales.y.beginAtZero = true;
            options.scales.y.max = 100;
            options.scales.y.title = { display: true, text: '%', color: '#a8adc7' };
            options.plugins.tooltip.callbacks = {
                title: itens => itens.length ? itens[0].raw.faixa : '',
                label: contexto => `${contexto.dataset.label}: ${numeroPt(contexto.parsed.y)}%`,
                afterBody: itens => {
                    if (!itens.length) return [];
                    const valor = itens[0].raw;
                    return valor.pico === null
                        ? ['Pico indisponível', `${valor.amostras} amostras`]
                        : [`${valor.amostras} amostras`];
                }
            };
            plotarGrafico(chave, canvasId, {
                type: 'bar',
                data: {
                    labels: nomesFaixas,
                    datasets: [{
                        label: `Média ${nomesComponentes[tipo]}`,
                        data: valores.map((valor, indice) => ({
                            x: nomesFaixas[indice],
                            y: valor.media,
                            pico: valor.pico,
                            amostras: valor.amostras,
                            faixa: nomesFaixas[indice]
                        })),
                        backgroundColor: `${cores[tipo]}cc`,
                        borderColor: cores[tipo],
                        borderWidth: 1,
                        borderRadius: 5,
                        maxBarThickness: 42,
                        grouped: false,
                        order: 0
                    }, {
                        label: `Pico ${nomesComponentes[tipo]}`,
                        data: valores.map((valor, indice) => ({
                            x: nomesFaixas[indice],
                            y: valor.pico,
                            pico: valor.pico,
                            amostras: valor.amostras,
                            faixa: nomesFaixas[indice]
                        })),
                        backgroundColor: `${cores[tipo]}33`,
                        borderColor: `${cores[tipo]}66`,
                        borderWidth: 1,
                        borderRadius: 5,
                        maxBarThickness: 54,
                        grouped: false,
                        // Desenha o pico primeiro, como uma sombra atrás da média.
                        order: 1
                    }]
                },
                options
            });
        });
    }

    function renderizarCapacidade() {
        const registros = dados?.capacidade || [];
        const servidores = servidoresVisiveisPorMedia();

        servidores.forEach(servidor => {
            const dias = [];
            const dataInicio = new Date(`${dados.periodoSemana.inicio}T00:00:00Z`);
            for (let indice = 0; indice < 7; indice++) {
                const dia = new Date(dataInicio);
                dia.setUTCDate(dia.getUTCDate() + indice);
                dias.push(dia.toISOString().slice(0, 10));
            }

            const mediasPorDia = new Map();
            for (const metrica of registros) {
                if (metrica.servidorId !== servidor.id || !metrica.inicio || !Number.isFinite(metrica.media)) continue;
                const dia = metrica.inicio.slice(0, 10);
                if (!dias.includes(dia)) continue;

                let grupo = mediasPorDia.get(dia);
                if (!grupo) {
                    grupo = { soma: 0, amostras: 0 };
                    mediasPorDia.set(dia, grupo);
                }
                const amostras = Number(metrica.amostras) > 0 ? Number(metrica.amostras) : 1;
                grupo.soma += metrica.media * amostras;
                grupo.amostras += amostras;
            }

            const valores = dias.map(dia => {
                const grupo = mediasPorDia.get(dia);
                return grupo ? grupo.soma / grupo.amostras : null;
            });
            const limite = Number.isFinite(servidor.limites.Disco?.maximo)
                ? servidor.limites.Disco.maximo
                : 90;
            const canvasId = `graficoDisco-${servidor.id}`;
            const vazioId = `discoVazio-${servidor.id}`;
            const chave = `disco_${servidor.id}`;

            if (!valores.some(Number.isFinite)) {
                mostrarEstadoGrafico(canvasId, vazioId, 'Sem medições de ocupação do disco no período disponível.');
                return;
            }

            mostrarCanvas(canvasId, vazioId);
            const labels = dias.map(dia => new Date(`${dia}T00:00:00Z`).toLocaleDateString('pt-BR', {
                timeZone: 'UTC', weekday: 'short', day: '2-digit'
            }));
            const datasets = [{
                label: 'Ocupação média diária',
                data: valores,
                borderColor: cores.Disco,
                backgroundColor: cores.Disco,
                pointRadius: 3,
                pointHoverRadius: 5,
                borderWidth: 2,
                tension: 0.2,
                spanGaps: false
            }];
            datasets.push({
                label: `Limite ${numeroPt(limite)}%`,
                data: dias.map(() => limite),
                borderColor: '#ff8799',
                backgroundColor: '#ff8799',
                borderDash: [3, 5],
                pointRadius: 0,
                borderWidth: 1,
                tension: 0
            });
            const options = temaChart();
            options.scales.x.grid.display = false;
            options.scales.x.ticks.autoSkip = true;
            options.scales.y.title = { display: true, text: '% ocupado', color: '#a8adc7' };
            options.scales.y.max = 100;
            options.plugins.tooltip.callbacks = {
                title: itens => itens.length
                    ? new Date(`${dias[itens[0].dataIndex]}T00:00:00Z`).toLocaleDateString('pt-BR', {
                        timeZone: 'UTC', weekday: 'long', day: '2-digit', month: 'long'
                    })
                    : '',
                label: item => `${item.dataset.label}: ${numeroPt(item.parsed.y)}%`,
            };
            plotarGrafico(chave, canvasId, {
                type: 'line',
                data: { labels, datasets },
                options
            });
        });
    }

    function renderizarDesempenho() {
        prepararCartoesDesempenho();
        renderizarUtilizacao();
        try {
            renderizarCapacidade();
        } catch (erro) {
            console.error('Falha ao renderizar capacidade de armazenamento:', erro);
            const servidor = dados?.servidores.find(item => String(item.id) === String(servidorSelecionadoId));
            if (servidor) {
                mostrarEstadoGrafico(
                    `graficoDisco-${servidor.id}`,
                    `discoVazio-${servidor.id}`,
                    `Não foi possível desenhar o gráfico de capacidade: ${erro.message}`
                );
            }
        }
    }

    function render() {
        const mostrarDetalhes = servidorSelecionadoId !== null;
        document.getElementById('monitoramentoAtual').hidden = false;
        document.getElementById('perfilUtilizacao').hidden = !mostrarDetalhes;
        document.getElementById('monitoramentoRede').hidden = !mostrarDetalhes;
        document.getElementById('resumoOperacional').hidden = false;

        if (!dados) return;

        mostrarResumo();
        renderizarServidores();

        if (mostrarDetalhes) {
            renderizarDesempenho();
            try {
                renderizarRede();
            } catch (erro) {
                console.error('Falha ao renderizar monitoramento de rede:', erro);
                document.getElementById('graficosRede').innerHTML =
                    `<p class="grafico-vazio">Não foi possível desenhar o gráfico de rede: ${escapar(erro.message)}</p>`;
            }
        }
    }

    document.getElementById('filtroEstadoServidor').addEventListener('change', evento => {
        filtroSaude = evento.target.value;
        mostrarResumo();
        renderizarServidores();
    });
    document.getElementById('buscaServidor').addEventListener('input', evento => {
        buscaServidor = evento.target.value;
        renderizarServidores();
    });
    document.getElementById('servidoresAtuais').addEventListener('click', evento => {
        const cartao = evento.target.closest('[data-servidor-id]');
        if (!cartao) return;
        servidorSelecionadoId = cartao.dataset.servidorId;
        render();
    });
    document.getElementById('servidoresAtuais').addEventListener('keydown', evento => {
        if (evento.key !== 'Enter' && evento.key !== ' ') return;
        const cartao = evento.target.closest('[data-servidor-id]');
        if (!cartao) return;
        evento.preventDefault();
        servidorSelecionadoId = cartao.dataset.servidorId;
        render();
    });
    document.getElementById('componente').addEventListener('change', () => {
        if (servidorSelecionadoId !== null && dados) renderizarDesempenho();
    });
    function expandirPainel(ativo) {
        document.body.classList.toggle('modo-telao', ativo);
        document.getElementById('expandirPainel').setAttribute('aria-pressed', String(ativo));
        const rotulo = ativo ? 'Sair da tela cheia' : 'Entrar em tela cheia';
        document.getElementById('rotuloTelaCheia').textContent = ativo ? 'Sair da tela cheia' : 'Tela cheia';
        document.getElementById('expandirPainel').setAttribute('aria-label', rotulo);
        document.getElementById('expandirPainel').title = rotulo;
        window.requestAnimationFrame(() => Object.values(charts).forEach(chart => chart?.resize()));
    }

    document.getElementById('expandirPainel').addEventListener('click', async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
        } catch (erro) {
            console.error('Não foi possível alternar a tela cheia:', erro);
            document.getElementById('expandirPainel').title = 'Tela cheia indisponível neste navegador';
        }
    });
    document.addEventListener('fullscreenchange', () => {
        expandirPainel(Boolean(document.fullscreenElement));
    });

    carregar();
    // Atualiza os dados a cada três minutos enquanto a página estiver visível.
    window.setInterval(() => {
        if (document.visibilityState === 'visible') carregar();
    }, intervaloAtualizacaoMs);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') carregar();
    });
});
