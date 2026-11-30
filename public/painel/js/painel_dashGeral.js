document.addEventListener('DOMContentLoaded', () => {
    'use strict';

    const cores = { CPU: '#2de2c0', RAM: '#b095fc', Disco: '#66a8ff' };
    const nomesComponentes = { CPU: 'CPU', RAM: 'Memória RAM', Disco: 'Disco' };
    const charts = { horarios: null, disco: null, rede: null };
    // Converte três minutos para milissegundos, unidade esperada por setInterval.
    const intervaloAtualizacaoMs = 3 * 60 * 1000;
    let dados = null;
    let visaoAtual = 'monitoramento';
    let carregando = false;
    let filtroSaude = 'todos';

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

    function prepararCartoesDesempenho() {
        const container = document.getElementById('graficosUtilizacao');
        const ordenados = ordenarServidoresPorMedia();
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
                    <div><span class="eyebrow">${indice === 0 ? 'MAIOR MÉDIA RECENTE' : `SERVIDOR ${String(indice + 1).padStart(2, '0')}`}</span><h3>${escapar(servidor.nome)}</h3><p>${empresa} · Média recente dos componentes: ${mediaRecente === null ? 'sem dados' : `${numeroPt(mediaRecente)}%`}</p></div>
                </header>
                <div class="graficos-servidor">
                    <section class="grafico-card">
                        <div class="titulo-grafico"><div><span class="eyebrow">ANÁLISE DE UTILIZAÇÃO</span><h4>Utilização média por faixa horária</h4></div><span class="tag">${nomesComponentes[document.getElementById('componente').value]}</span></div>
                        <div class="grafico-container"><canvas id="graficoHorarios-${servidor.id}" class="grafico" role="img" aria-label="Média de utilização por faixa horária no servidor ${escapar(servidor.nome)}"></canvas></div>
                        <p id="horariosVazio-${servidor.id}" class="grafico-vazio" hidden></p>
                    </section>
                    <section class="grafico-card">
                        <div class="titulo-grafico"><div><span class="eyebrow">CAPACIDADE DE ARMAZENAMENTO</span><h4>Ocupação do disco por dia</h4><p>Semana ${inicioSemana}–${fimSemana}</p></div></div>
                        <div class="legenda"><span><i class="disco"></i>Ocupação observada</span><span><i class="limite"></i>Limite configurado</span></div>
                        <div class="grafico-container"><canvas id="graficoDisco-${servidor.id}" class="grafico" role="img" aria-label="Ocupação diária observada do disco no servidor ${escapar(servidor.nome)}"></canvas></div>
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
        const servidoresAlerta = dados.servidores.filter(servidor => ['critico', 'pico'].includes(estadoDoServidor(servidor)));
        const servidoresSaudaveis = dados.servidores.filter(servidor => estadoDoServidor(servidor) === 'normal');
        let maiorPressao = null;
        const limites = { CPU: [], RAM: [], Disco: [] };

        for (const servidor of dados.servidores) {
            for (const tipo of ['CPU', 'RAM', 'Disco']) {
                const limite = servidor.limites[tipo]?.maximo;
                if (Number.isFinite(limite) && !limites[tipo].includes(limite)) limites[tipo].push(limite);
                const metrica = servidor.componentes[tipo];
                const estado = avaliarComponente(metrica);
                if (!['normal', 'pico', 'elevado'].includes(estado)) continue;
                const pressao = limite === 0 ? Infinity : metrica.media / limite;
                if (!maiorPressao || pressao > maiorPressao.pressao) maiorPressao = { servidor, tipo, metrica, pressao, estado };

            }
        }

        const configuracoes = ['CPU', 'RAM', 'Disco'].map(tipo => {
            const valores = limites[tipo];
            const texto = valores.length === 1 ? `${numeroPt(valores[0])}%` : valores.length ? 'Por servidor' : '—';
            const configurados = dados.servidores.filter(servidor => Number.isFinite(servidor.limites[tipo]?.maximo)).length;
            return `<span>${nomesComponentes[tipo]}<b>${texto}</b>${configurados < dados.servidores.length ? `<small>${configurados}/${dados.servidores.length} configurados</small>` : ''}</span>`;
        }).join('');
        document.getElementById('resumoOperacional').innerHTML = `
            <button class="kpi-saude kpi-filtro kpi-alerta ${filtroSaude === 'alerta' ? 'selecionada estado-critico' : ''}" type="button" data-filtro-saude="alerta" aria-pressed="${filtroSaude === 'alerta'}">
                <span>Servidores em alerta</span><strong>${servidoresAlerta.length}</strong>
            </button>
            <button class="kpi-saude kpi-filtro kpi-saudavel ${filtroSaude === 'saudavel' ? 'selecionada estado-normal' : ''}" type="button" data-filtro-saude="saudavel" aria-pressed="${filtroSaude === 'saudavel'}">
                <span>Servidores saudáveis</span><strong>${servidoresSaudaveis.length}</strong>
            </button>
            <article class="kpi-saude ${maiorPressao && maiorPressao.estado !== 'normal' ? 'estado-critico' : ''}">
                <span title="Maior relação entre uso médio e limite configurado">Recurso mais pressionado</span>
                <strong>${maiorPressao ? `${numeroPt(maiorPressao.metrica.media)}%` : '—'}</strong>
                <small>${maiorPressao ? `${nomesComponentes[maiorPressao.tipo]} · ${escapar(maiorPressao.servidor.nome)} · limite ${numeroPt(maiorPressao.metrica.limite)}%` : 'Aguardando medições recentes e limites'}</small>
            </article>
            <a class="kpi-saude kpi-configuracoes" href="./painel_config.html#metricas">
                <span>Limites de operação <span aria-hidden="true"></span></span>
                <div class="limites-componentes">${configuracoes}</div>
            </a>`;

        document.querySelectorAll('[data-filtro-saude]').forEach(botao => {
            botao.addEventListener('click', () => {
                filtroSaude = filtroSaude === botao.dataset.filtroSaude ? 'todos' : botao.dataset.filtroSaude;
                mostrarResumo();
                renderizarServidores();
            });
        });
    }

    function estadoDoServidor(servidor) {
        const estados = ['CPU', 'RAM', 'Disco'].map(tipo => avaliarComponente(servidor.componentes[tipo]));
        if (estados.includes('elevado')) return 'critico';
        if (estados.includes('pico')) return 'pico';
        if (estados.every(estado => estado === 'normal')) return 'normal';
        return 'sem-dados';
    }

    function renderizarServidores() {
        if (!dados) return;
        document.getElementById('totalServidoresSaude').textContent = `${dados.servidores.length} servidores`;
        const prioridade = { critico: 0, pico: 1, 'sem-dados': 2, normal: 3 };
        const servidoresOrdenados = [...dados.servidores].sort((a, b) =>
            prioridade[estadoDoServidor(a)] - prioridade[estadoDoServidor(b)] || a.nome.localeCompare(b.nome, 'pt-BR')
        );
        const rotulos = {
            normal: 'Saudável', elevado: 'Uso elevado', pico: 'Pico detectado',
            'sem-dados': 'Sem medição', 'sem-limite': 'Sem limite', desatualizado: 'Desatualizado'
        };

        const filtrados = servidoresOrdenados.filter(servidor => {
            const estado = estadoDoServidor(servidor);
            if (filtroSaude === 'alerta') return ['critico', 'pico'].includes(estado);
            if (filtroSaude === 'saudavel') return estado === 'normal';
            return true;
        });
        document.getElementById('servidoresAtuais').innerHTML = filtrados.map(servidor => {
            const estado = estadoDoServidor(servidor);
            const componentes = ['CPU', 'RAM', 'Disco'].map(tipo => {
                const metrica = servidor.componentes[tipo];
                const avaliacao = avaliarComponente(metrica);
                const limite = metrica?.limite ?? servidor.limites[tipo]?.maximo;
                const detalhe = metrica
                    ? `Média ${numeroPt(metrica.media)}% · pico ${Number.isFinite(metrica.maximo) ? numeroPt(metrica.maximo) + '%' : 'indisponível'} · medição ${dataHora(metrica.ultimaAmostra || metrica.inicio)}`
                    : 'Aguardando coleta';
                return `<div class="indicador-componente ${avaliacao}" title="${escapar(detalhe)}">
                    <div class="componente-cabecalho"><span>${nomesComponentes[tipo]}</span></div>
                    <strong>${metrica ? `${numeroPt(metrica.media)}%` : '—'}</strong>
                    <progress max="100" value="${metrica ? Math.max(0, Math.min(100, metrica.media)) : 0}" aria-label="Uso médio ${nomesComponentes[tipo]}"></progress>
                    <small>${Number.isFinite(limite) ? `Limite ${numeroPt(limite)}%` : 'Limite não configurado'}${avaliacao === 'pico' && Number.isFinite(metrica.maximo) ? ` · pico ${numeroPt(metrica.maximo)}%` : ''}</small>
                </div>`;
            }).join('');
            return `<article class="servidor-atual ${estado}" id="servidor-saude-${servidor.id}">
                <div class="servidor-identidade">
                    <div><span class="servidor-plataforma">${escapar(dados.empresa?.nome || '')}</span><strong>${escapar(servidor.nome)}</strong></div>
                </div>
                <div class="componentes-atuais">${componentes}</div>
                <span class="resumo-servidor">${servidor.ultimaMedicao || servidor.ultimaAmostra ? `Medição ${escapar(dataHora(servidor.ultimaMedicao || servidor.ultimaAmostra))}` : 'Aguardando primeira medição'}</span>
            </article>`;
        }).join('') || `<p class="sem-dados">${filtroSaude === 'alerta' ? 'Nenhum servidor em alerta.' : filtroSaude === 'saudavel' ? 'Nenhum servidor saudável.' : 'Nenhum servidor cadastrado nesta empresa.'}</p>`;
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
        const servidores = dados.servidoresRede || dados.servidores;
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
                    <span class="tag">${indice === 0 ? 'Maior perda recente' : 'Últimos 30 min'}</span>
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
        const servidores = ordenarServidoresPorMedia().map(item => item.servidor);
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
                afterLabel: contexto => {
                    const valor = contexto.raw;
                    const pico = valor.pico === null ? 'Pico indisponível' : `Pico observado: ${numeroPt(valor.pico)}%`;
                    return [pico, `${valor.amostras} amostras`];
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
                        maxBarThickness: 42
                    }]
                },
                options
            });
        });
    }

    function datasSemana() {
        const datas = [];
        const atual = new Date(`${dados.periodoSemana.inicio}T00:00:00Z`);
        for (let i = 0; i < 7; i++) {
            datas.push(atual.toISOString().slice(0, 10));
            atual.setUTCDate(atual.getUTCDate() + 1);
        }
        return datas;
    }

    function renderizarCapacidade() {
        const datas = datasSemana();
        const registros = dados?.capacidade || [];
        const servidores = ordenarServidoresPorMedia().map(item => item.servidor);

        servidores.forEach(servidor => {
            const historico = registros.filter(item => item.servidorId === servidor.id)
                .sort((a, b) => a.dia.localeCompare(b.dia))
                .slice(-28);
            // Indexa o histórico por data para localizar a ocupação de cada dia da semana rapidamente.
            const porDia = new Map(historico.map(item => [item.dia, item.media]));
            const observadosSemana = datas.map(dia => porDia.has(dia) ? porDia.get(dia) : null);
            const limite = servidor.limites.Disco?.maximo;
            const datasets = [{
                label: 'Ocupação observada',
                data: observadosSemana,
                borderColor: cores.Disco,
                backgroundColor: cores.Disco,
                pointRadius: 3,
                pointHoverRadius: 5,
                borderWidth: 2,
                tension: 0.2,
                spanGaps: false
            }];

            if (limite !== null && limite !== undefined) {
                datasets.push({
                    label: `Limite ${numeroPt(limite)}%`,
                    data: datas.map(() => limite),
                    borderColor: '#ff8799',
                    backgroundColor: '#ff8799',
                    borderDash: [3, 5],
                    pointRadius: 0,
                    borderWidth: 1,
                    tension: 0
                });
            }
            const canvasId = `graficoDisco-${servidor.id}`;
            const vazioId = `discoVazio-${servidor.id}`;
            const chave = `disco_${servidor.id}`;
            const algumDado = datasets.some(dataset => dataset.data.some(valor => valor !== null));
            if (!algumDado) {
                mostrarEstadoGrafico(canvasId, vazioId, 'Sem medições de disco disponíveis para este servidor.');
                return;
            }

            mostrarCanvas(canvasId, vazioId);
            const options = temaChart();
            options.scales.x.grid.display = false;
            options.scales.x.ticks.callback = (_, indice) => {
                const dia = new Date(`${datas[indice]}T00:00:00Z`);
                return dia.toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'short', day: '2-digit' });
            };
            const valoresVisiveis = datasets.flatMap(dataset => dataset.data).filter(Number.isFinite);
            const maiorValor = Math.max(100, ...valoresVisiveis);
            options.scales.y.max = Math.max(100, Math.ceil(maiorValor / 10) * 10);
            options.plugins.tooltip.callbacks = {
                title: itens => itens.length ? new Date(`${datas[itens[0].dataIndex]}T00:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', dateStyle: 'full' }) : ''
            };
            plotarGrafico(chave, canvasId, {
                type: 'line',
                data: { labels: datas, datasets },
                options
            });
        });
    }

    function renderizarDesempenho() {
        prepararCartoesDesempenho();
        renderizarUtilizacao();
        renderizarCapacidade();
    }

    function render() {
        document.getElementById('monitoramentoAtual').hidden = visaoAtual !== 'monitoramento';
        document.getElementById('perfilUtilizacao').hidden = visaoAtual !== 'desempenho';
        document.getElementById('monitoramentoRede').hidden = visaoAtual !== 'rede';
        document.getElementById('resumoOperacional').hidden = visaoAtual !== 'monitoramento';
        document.getElementById('abrirMonitoramento').setAttribute('aria-pressed', String(visaoAtual === 'monitoramento'));
        document.getElementById('abrirPerfil').setAttribute('aria-pressed', String(visaoAtual === 'desempenho'));
        document.getElementById('abrirRede').setAttribute('aria-pressed', String(visaoAtual === 'rede'));

        if (!dados) return;

        mostrarResumo();
        renderizarServidores();

        if (visaoAtual === 'desempenho') {
            renderizarDesempenho();
        }
        if (visaoAtual === 'rede') renderizarRede();
    }

    function trocarVisao(visao) {
        visaoAtual = visao;
        render();
    }

    document.getElementById('abrirMonitoramento').addEventListener('click', () => trocarVisao('monitoramento'));
    document.getElementById('abrirPerfil').addEventListener('click', () => trocarVisao('desempenho'));
    document.getElementById('abrirRede').addEventListener('click', () => trocarVisao('rede'));
    document.getElementById('componente').addEventListener('change', () => {
        if (visaoAtual === 'desempenho' && dados) renderizarDesempenho();
    });
    function expandirPainel(ativo) {
        document.body.classList.toggle('modo-telao', ativo);
        document.getElementById('expandirPainel').setAttribute('aria-pressed', String(ativo));
        document.getElementById('expandirPainel').textContent = ativo ? 'Sair do telão' : 'Modo telão';
        window.requestAnimationFrame(() => Object.values(charts).forEach(chart => chart?.resize()));
    }

    document.getElementById('expandirPainel').addEventListener('click', () => {
        expandirPainel(!document.body.classList.contains('modo-telao'));
    });
    document.addEventListener('keydown', evento => {
        if (evento.key === 'Escape' && document.body.classList.contains('modo-telao')) expandirPainel(false);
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