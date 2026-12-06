(() => {
    'use strict';

    // quem não é admin vê a tela de acesso restrito (o shell troca o conteúdo): não há nada pra ligar
    if (!document.getElementById('painel-metricas')) return;

    const esc = SGModal.escapar;
    const normalizar = (texto) =>
        texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const formatarIntervalo = (s) => (s >= 60 && s % 60 === 0 ? `${s / 60}min` : `${s}s`);
    const definirResumo = (painel, chave, valor) => {
        const el = painel.querySelector(`[data-resumo="${chave}"]`);
        if (el) el.textContent = valor;
    };

    // ---------- Abas ----------

    const ABAS = ['metricas', 'alertas', 'funcionarios'];
    const botoesAba = document.querySelectorAll('[data-tab]');
    const paineis = document.querySelectorAll('[data-panel]');

    function abrirAba(nome) {
        if (!ABAS.includes(nome)) nome = 'metricas';
        botoesAba.forEach((botao) => {
            const ativo = botao.dataset.tab === nome;
            botao.classList.toggle('active', ativo);
            botao.setAttribute('aria-selected', String(ativo));
            botao.tabIndex = ativo ? 0 : -1;
        });
        paineis.forEach((painel) => {
            const ativo = painel.dataset.panel === nome;
            painel.classList.toggle('is-visible', ativo);
            painel.hidden = !ativo;
        });
        history.replaceState(null, '', `#${nome}`);
    }

    botoesAba.forEach((botao, indice) => {
        botao.addEventListener('click', () => abrirAba(botao.dataset.tab));
        botao.addEventListener('keydown', (evento) => {
            if (evento.key !== 'ArrowRight' && evento.key !== 'ArrowLeft') return;
            const passo = evento.key === 'ArrowRight' ? 1 : -1;
            const proximo = botoesAba[(indice + passo + botoesAba.length) % botoesAba.length];
            abrirAba(proximo.dataset.tab);
            proximo.focus();
        });
    });

    // ---------- Utilitários de Requisição e Sessão ----------

    const ID_USUARIO = Number(sessionStorage.getItem('ID_USUARIO'));
    // O shell fornece a empresa selecionada no painel Root, quando houver.
    let idEmpresa = Number(SG.empresa && SG.empresa.codigo) || Number(sessionStorage.getItem('ID_EMPRESA')) || null;

    async function chamar(url, opcoes) {
        const resposta = await fetch(url, {
            ...opcoes,
            headers: {
                ...(opcoes && opcoes.headers),
                Authorization: `Bearer ${sessionStorage.getItem('TOKEN')}`
            }
        });
        if (resposta.status === 401) {
            sessionStorage.clear();
            window.location.href = '../login/login.html';
        }
        let corpo = null;
        try { corpo = await resposta.json(); } catch (e) { /* resposta sem corpo */ }
        if (!resposta.ok) throw new Error((corpo && corpo.mensagem) || 'Erro ao falar com o servidor.');
        return corpo;
    }

    const enviarJson = (metodo, corpo) => ({
        method: metodo,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo)
    });

    async function obterEmpresa() {
        if (idEmpresa) return idEmpresa;
        if (!Number.isInteger(ID_USUARIO) || ID_USUARIO <= 0) throw new Error('Sessão inválida. Faça login novamente.');
        const perfil = await chamar(`/perfil/${ID_USUARIO}`);
        idEmpresa = Number(perfil.empresa_id);
        sessionStorage.setItem('ID_EMPRESA', String(idEmpresa));
        return idEmpresa;
    }

    // Mostra erro dentro do modal aberto (ou aviso, se não houver modal)
    function erroNoModal(mensagem) {
        const geral = document.querySelector('[data-erro-geral]');
        if (!geral) { SGModal.fechar(); return SGModal.aviso(mensagem); }
        geral.textContent = mensagem;
        geral.style.display = 'block';
    }

    // ---------- Métricas (ligadas ao banco e ao tipo de componente) ----------

    const ICONES = [
        { valor: 'microchip',        cor: 'ciano',    hex: 'var(--verde)', html: '<i class="fa-solid fa-microchip"></i>' },
        { valor: 'memory',           cor: 'roxo',     hex: 'var(--roxo)',  html: '<i class="fa-solid fa-memory"></i>' },
        { valor: 'hard-drive',       cor: 'laranja',  hex: '#ffa94d',      html: '<i class="fa-solid fa-hard-drive"></i>' },
        { valor: 'network-wired',    cor: 'azul',     hex: 'var(--azul)',  html: '<i class="fa-solid fa-network-wired"></i>' },
        { valor: 'stopwatch',        cor: 'magenta',  hex: '#e04dd0',      html: '<i class="fa-solid fa-stopwatch"></i>' },
        { valor: 'temperature-half', cor: 'vermelho', hex: '#ff5e7a',      html: '<i class="fa-solid fa-temperature-half"></i>' }
    ];

    // Mapeamento estrito baseado no TIPO do componente
    const ICONES_POR_TIPO = {
        'cpu': 'microchip',
        'ram': 'memory',
        'armazenamento': 'hard-drive',
        'disco': 'hard-drive',
        'rede': 'network-wired'
    };

    const iconeDeTipo = (tipoComponente) => {
        const t = normalizar(tipoComponente || '');
        for (let chave in ICONES_POR_TIPO) {
            if (t.includes(chave)) {
                return ICONES.find(i => i.valor === ICONES_POR_TIPO[chave]) || ICONES[0];
            }
        }
        return ICONES[0];
    };

    const UNIDADES = ['%', 'Mbps', 'ms', '°C', 'MB'];
    const INTERVALOS = [5, 10, 15, 30, 60, 300];
    const metricasUsadasNasDashboards = [
        'USO_CPU', 'USO_RAM', 'USO_DISCO',
        'TAXA_ENVIO_REDE', 'TAXA_RECEBIMENTO_REDE',
        'PERDA_PACOTES', 'CAPACIDADE_REDE'
    ];

    let metricas = [];
    let metricasAlertas = [];

    // Rótulo de apresentação: preserva o nome armazenado no banco.
    const nomeExibicaoMetrica = (nome) =>
        nome === 'Uso da Memória' ? 'Uso Memoria RAM' : nome;

    const painelM = document.getElementById('painel-metricas');
    const listaM = document.getElementById('lista-metricas');
    const buscaM = document.getElementById('busca-metrica');
    const vazioM = painelM.querySelector('.sem-resultados');
    const notaM = painelM.querySelector('[data-resumo="nota"]');
    const notaPadrao = notaM.textContent;
    let timerNota;

    async function carregarMetricas() {
        try {
            const empresa = await obterEmpresa();
            const [linhas, linhasAlertas] = await Promise.all([
                chamar(`/config/metricas/${empresa}`),
                chamar(`/config/metricas/alertas/${empresa}`)
            ]);
            metricas = linhas.map((l) => ({
                id: l.id,
                idConfiguracao: Number(l.id_config_metrica),
                perdaPacotes: l.tipo_metrica === 'PERDA_PACOTES',
                servidorId: Number(l.servidor_id),
                servidor: l.servidor,
                limiteMaximo: l.limite_maximo,
                limiteMinimo: l.limite_minimo,
                idEquipamentoComponente: l.id_equipamento_componente,
                nome: nomeExibicaoMetrica(l.nome),
                unidade: String(l.unidade || ''),
                tipoComponente: l.tipo_componente === 'REDE' ? 'Rede' : l.tipo_componente || 'CPU',
                intervalo: Number(l.intervalo),
                ativa: Boolean(l.ativa)
            }));
            metricasAlertas = linhasAlertas.map((l) => ({
                id: Number(l.id),
                idConfiguracao: l.id_config_metrica == null ? null : Number(l.id_config_metrica),
                perdaPacotes: l.tipo_metrica === 'PERDA_PACOTES',
                servidorId: Number(l.servidor_id),
                servidor: l.servidor,
                limiteMaximo: l.limite_maximo,
                limiteMinimo: l.limite_minimo,
                idEquipamentoComponente: Number(l.id_equipamento_componente),
                nome: nomeExibicaoMetrica(l.nome),
                unidade: String(l.unidade || ''),
                tipoMetrica: String(l.tipo_metrica || ''),
                tipoComponente: l.tipo_componente === 'REDE' ? 'Rede' : l.tipo_componente || 'CPU',
                intervalo: Number(l.intervalo),
                ativa: Boolean(l.ativa)
            })).filter((metrica) => {
                const tipo = String(metrica.tipoMetrica || '').toUpperCase();
                const componente = String(metrica.tipoComponente || '').toUpperCase();
                const usoDeComponenteExibido = tipo === 'USO' &&
                    ['CPU', 'RAM', 'ARMAZENAMENTO', 'DISCO'].includes(componente);
                return metricasUsadasNasDashboards.includes(tipo) || usoDeComponenteExibido;
            });
            desenharMetricas();
            prepararAlertas();
        } catch (erro) {
            console.error('Erro ao carregar métricas:', erro);
            estadoAlertas.textContent = erro.message || 'Não foi possível carregar as métricas.';
            estadoAlertas.classList.add('is-erro');
            SGModal.aviso(erro.message || 'Não foi possível carregar as métricas.');
        }
    }

    function desenharMetricas() {
        listaM.innerHTML = metricas.map((m) => {
            const icone = iconeDeTipo(m.tipoComponente);
            const listaIntervalos = INTERVALOS.includes(m.intervalo) ? INTERVALOS : [...INTERVALOS, m.intervalo].sort((a, b) => a - b);
            const opcoes = listaIntervalos.map((s) =>
                `<option value="${s}" ${s === m.intervalo ? 'selected' : ''}>${formatarIntervalo(s)}</option>`
            ).join('');

            return `
            <div class="linha linha-metrica ${m.ativa ? '' : 'is-inativa'}" data-configuracao="${m.idConfiguracao}">
                <div class="col-metrica">
                    <span class="icone-metrica cor-${icone.cor}">${icone.html}</span>
                    <div>
                        <p class="item-nome">${esc(m.nome)}</p>
                        <small style="color: var(--texto-suave); font-size: 11px;">
                            ${m.perdaPacotes ? esc(m.servidor) : `Tipo: ${esc(m.tipoComponente)}`}
                        </small>
                        ${m.perdaPacotes ? `<div><button type="button" class="btn-sg btn-ghost" data-acao="limite-rede"
                            data-perm="editar">Limite: ${m.limiteMaximo == null
                                ? 'não configurado' : `${Number(m.limiteMaximo).toLocaleString('pt-BR')}%`}</button></div>` : ''}
                    </div>
                </div>
                <div class="col-unidade"><span class="chip-unidade">${esc(m.unidade)}</span></div>
                <div class="col-intervalo">
                    <select class="select-sg" aria-label="Intervalo de coleta de ${esc(m.nome)}">${opcoes}</select>
                </div>
                <div class="col-estado">
                    <label class="switch">
                        <input type="checkbox" ${m.ativa ? 'checked' : ''} aria-label="Ativar ${esc(m.nome)}">
                        <span class="switch-track"></span>
                    </label>
                    <span class="estado-texto">${m.ativa ? 'Ativa' : 'Inativa'}</span>
                </div>
                <div class="col-acoes">
                    <button type="button" class="btn-sg btn-ghost" data-acao="editar-metrica" data-perm="editar"><i class="fa-solid fa-pen"></i> Editar</button>
                    <button type="button" class="btn-sg btn-danger" data-acao="remover-metrica" data-perm="excluir"><i class="fa-regular fa-trash-can"></i> Remover</button>
                </div>
            </div>`;
        }).join('');

        filtrarMetricas();
        resumirMetricas();
        SG.reaplicarPermissoes();
    }

    function resumirMetricas() {
        const ativas = metricas.filter((m) => m.ativa);
        definirResumo(painelM, 'total', metricas.length);
        definirResumo(painelM, 'ativas', ativas.length);
        definirResumo(painelM, 'inativas', metricas.length - ativas.length);
        definirResumo(painelM, 'menor', ativas.length ? formatarIntervalo(Math.min(...ativas.map((m) => m.intervalo))) : '—');
    }

    function filtrarMetricas() {
        const termo = normalizar(buscaM.value);
        let visiveis = 0;
        listaM.querySelectorAll('.linha-metrica').forEach((linha) => {
            const metrica = metricas.find((m) => m.idConfiguracao === Number(linha.dataset.configuracao));
            if (!metrica) return;
            const mostrar = normalizar(metrica.nome).includes(termo);
            linha.hidden = !mostrar;
            if (mostrar) visiveis++;
        });
        vazioM.hidden = visiveis > 0;
    }

    buscaM.addEventListener('input', filtrarMetricas);

    listaM.addEventListener('change', (evento) => {
        const linha = evento.target.closest('.linha-metrica');
        if (!linha) return;
        const metrica = metricas.find((m) => m.idConfiguracao === Number(linha.dataset.configuracao));
        if (!metrica) return;

        if (evento.target.matches('select')) metrica.intervalo = Number(evento.target.value);
        if (evento.target.matches('input[type="checkbox"]')) {
            metrica.ativa = evento.target.checked;
            linha.classList.toggle('is-inativa', !metrica.ativa);
            linha.querySelector('.estado-texto').textContent = metrica.ativa ? 'Ativa' : 'Inativa';
        }
        resumirMetricas();
    });

    document.getElementById('salvar-metricas').addEventListener('click', async () => {
        try {
            const empresa = await obterEmpresa();
            const payload = metricas.map((m) => ({
                id: m.id,
                idEquipamentoComponente: m.idEquipamentoComponente,
                intervalo: m.intervalo,
                ativa: m.ativa
            }));
            await chamar('/config/metricas/salvar-todas', enviarJson('PUT', { idEmpresa: empresa, metricas: payload }));

            notaM.textContent = 'Alterações salvas. Entram em vigor no próximo ciclo de coleta.';
            clearTimeout(timerNota);
            timerNota = setTimeout(() => (notaM.textContent = notaPadrao), 3500);
            SGModal.aviso('Configurações de métricas salvas.');
        } catch (erro) {
            SGModal.aviso(erro.message || 'Erro ao salvar métricas.');
        }
    });

    async function concluirMetrica(promessa, mensagemOk) {
        try {
            await promessa;
            SGModal.fechar();
            SGModal.aviso(mensagemOk);
            await carregarMetricas();
        } catch (erro) {
            erroNoModal(erro.message);
        }
    }

    // ---------- Alertas e limites por servidor ----------

    const servidorAlertas = document.getElementById('servidor-alertas');
    const buscaAlerta = document.getElementById('busca-alerta');
    const listaAlertas = document.getElementById('lista-alertas');
    const estadoAlertas = document.getElementById('estado-alertas');
    const acoesLoteAlertas = document.getElementById('acoes-lote-alertas');
    const resumoLoteAlertas = document.getElementById('resumo-lote-alertas');
    const botaoSalvarLote = document.getElementById('salvar-lote-alertas');
    const rascunhosAlertas = new Map();
    const textoLimite = (valor) => valor == null ? '' : String(valor);
    const numeroLimite = (valor) => valor.trim() === '' ? null : Number(valor);
    const formatarLimite = (valor, unidade) => `${Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${unidade}`;

    function chaveRascunho(escopo, idMetrica) {
        return `${escopo}:${idMetrica}`;
    }

    function rascunhoAlerta(escopo, metrica, atual, selecionada) {
        const chave = chaveRascunho(escopo, metrica.id);
        if (!rascunhosAlertas.has(chave)) {
            rascunhosAlertas.set(chave, {
                minimo: textoLimite(atual.limiteMinimo),
                maximo: textoLimite(atual.limiteMaximo),
                selecionada: selecionada !== false
            });
        }
        return rascunhosAlertas.get(chave);
    }

    function prepararAlertas() {
        const anterior = servidorAlertas.value;
        const servidores = new Map(metricasAlertas.map(m => [m.servidorId, m.servidor]));
        const opcoes = [...servidores].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'pt-BR'))
            .map(([id, nome]) => `<option value="${id}">${esc(nome)}</option>`).join('');
        servidorAlertas.innerHTML = `<option value="todos">Todos os servidores</option>${opcoes}`;
        servidorAlertas.disabled = servidores.size === 0;
        servidorAlertas.value = anterior && (anterior === 'todos' || servidores.has(Number(anterior)) ) ? anterior : 'todos';
        desenharAlertas();
    }

    function atualizarPreviaAlerta(formulario, metrica) {
        const minimo = numeroLimite(formulario.elements.limiteMinimo.value);
        const maximo = numeroLimite(formulario.elements.limiteMaximo.value);
        formulario.elements.limiteMaximo.setCustomValidity(
            minimo !== null && maximo !== null && minimo > maximo
                ? 'O limite máximo não pode ser menor que o mínimo.' : ''
        );
        const partes = [];
        if (minimo === null && maximo === null) {
            partes.push('Sem alertas configurados para esta métrica.');
        } else {
            if (minimo !== null) partes.push(`Crítico abaixo de ${formatarLimite(minimo, metrica.unidade)}.`);
            if (maximo !== null) partes.push(`Crítico acima de ${formatarLimite(maximo, metrica.unidade)}.`);
            if (maximo > 0) partes.push(`Atenção a partir de ${formatarLimite(maximo * 0.9, metrica.unidade)}.`);
        }
        if (!metrica.ativa) partes.push('A coleta está desativada em uma ou mais configurações. Ative-a na aba Métricas para avaliar alertas.');
        formulario.querySelector('.alerta-previa').textContent = partes.join(' ');
    }

    function limitesMaisFrequentes(linhas) {
        const grupos = new Map();
        let selecionado = null;
        let maior = 0;
        for (const linha of linhas) {
            const chave = `${textoLimite(linha.limiteMinimo)}|${textoLimite(linha.limiteMaximo)}`;
            const grupo = grupos.get(chave) || { minimo: linha.limiteMinimo, maximo: linha.limiteMaximo, quantidade: 0 };
            grupo.quantidade++;
            grupos.set(chave, grupo);
            if (grupo.quantidade > maior) {
                maior = grupo.quantidade;
                selecionado = grupo;
            }
        }
        return { limites: selecionado || { minimo: null, maximo: null }, variacoes: grupos.size };
    }

    function agruparMetricas(linhas) {
        const grupos = new Map();
        for (const linha of linhas) {
            if (!grupos.has(linha.id)) grupos.set(linha.id, []);
            grupos.get(linha.id).push(linha);
        }
        return [...grupos.values()].map(servidores => ({ ...servidores[0], servidores }));
    }

    function desenharFormulario(metrica, escopo, linhas, emLote) {
        const atual = emLote ? limitesMaisFrequentes(linhas).limites : metrica;
        const rascunho = rascunhoAlerta(escopo, metrica, atual, true);
        const chave = chaveRascunho(escopo, metrica.id);
        const maximo = metrica.unidade.trim() === '%' ? 100 : 99999999.99;
        const diferenca = emLote ? limitesMaisFrequentes(linhas).variacoes : 1;
        const detalhe = emLote
            ? `${linhas.length} servidores · ${diferenca > 1 ? 'configurações atuais diferentes; ao salvar, todas serão substituídas' : 'mesma configuração atual'}`
            : `${esc(metrica.servidor)} · ${esc(metrica.tipoComponente)} · Coleta ${metrica.ativa ? 'habilitada' : 'desabilitada'}`;

        return `<form class="alerta-metrica ${emLote ? 'alerta-metrica-lote' : ''}" data-alerta-chave="${esc(chave)}"
            data-id-metrica="${metrica.id}" data-lote="${emLote}" aria-label="Limites de ${esc(metrica.nome)}" novalidate>
            ${emLote ? `<div class="alerta-lote-cabecalho"><h3>${esc(metrica.nome)}</h3>
                <label class="alerta-lote-selecao"><input type="checkbox" name="selecionarMetrica" ${rascunho.selecionada ? 'checked' : ''}> Incluir no lote</label></div>` : `<h3>${esc(metrica.nome)}</h3>`}
            <small class="alerta-lote-detalhe">${detalhe} · ${esc(metrica.tipoComponente)}</small>
            <fieldset class="alerta-campos">
                <label for="alerta-min-${esc(chave)}">Mínimo (${esc(metrica.unidade)})
                    <input id="alerta-min-${esc(chave)}" class="select-sg" type="number" name="limiteMinimo"
                        min="0" max="${maximo}" step="0.01" inputmode="decimal" placeholder="Sem mínimo" value="${esc(rascunho.minimo)}">
                </label>
                <label for="alerta-max-${esc(chave)}">Máximo (${esc(metrica.unidade)})
                    <input id="alerta-max-${esc(chave)}" class="select-sg" type="number" name="limiteMaximo"
                        min="0" max="${maximo}" step="0.01" inputmode="decimal" placeholder="Sem máximo" value="${esc(rascunho.maximo)}">
                </label>
            </fieldset>
            <p class="alerta-previa"></p>
            ${emLote ? '' : `<div class="alerta-acoes">
                <button type="submit" class="btn-sg btn-primary" data-perm="configurar">Salvar limites</button>
                <button type="button" class="btn-sg btn-ghost" data-limites-limpar data-perm="configurar">Limpar campos</button>
            </div><p class="alerta-mensagem" role="status" aria-live="polite"></p>`}
        </form>`;
    }

    function desenharAlertas() {
        const termo = normalizar(buscaAlerta.value);
        const emLote = servidorAlertas.value === 'todos';
        const filtradas = metricasAlertas.filter(m => (emLote || m.servidorId === Number(servidorAlertas.value)) &&
            normalizar(`${m.nome} ${m.tipoComponente}`).includes(termo));
        const grupos = emLote ? agruparMetricas(filtradas) : filtradas;
        estadoAlertas.classList.remove('is-erro');
        acoesLoteAlertas.hidden = !emLote || grupos.length === 0;
        estadoAlertas.textContent = !metricasAlertas.length
            ? 'Nenhuma métrica disponível nos componentes dos servidores desta empresa.'
            : !grupos.length ? 'Nenhuma métrica encontrada para este filtro.'
                : emLote
                    ? `${grupos.length} métricas disponíveis. Marque as que deseja aplicar em todos os servidores.`
                : `${grupos.length} métricas disponíveis para ${servidorAlertas.selectedOptions[0]?.textContent || 'o servidor'}.`;
        resumoLoteAlertas.textContent = `O lote atualiza somente as métricas marcadas; as demais configurações ficam como estão.`;
        const quantidadeServidores = emLote
            ? new Set(metricasAlertas.map(m => m.servidorId)).size
            : 1;
        botaoSalvarLote.textContent = `Aplicar limites selecionados a ${quantidadeServidores} servidor${quantidadeServidores === 1 ? '' : 'es'}`;
        listaAlertas.innerHTML = grupos.map(m => desenharFormulario(m, emLote ? 'todos' : String(m.servidorId), emLote ? m.servidores : [m], emLote)).join('');
        listaAlertas.querySelectorAll('form').forEach(formulario => {
            const metrica = emLote
                ? grupos.find(m => m.id === Number(formulario.dataset.idMetrica))
                : grupos.find(m => m.id === Number(formulario.dataset.idMetrica));
            atualizarPreviaAlerta(formulario, metrica);
        });
        SG.reaplicarPermissoes();
    }

    async function aplicarLimites(servidorId, metricasLote, mensagemDestino) {
        const empresa = await obterEmpresa();
        const resposta = await chamar('/config/metricas/limites-lote', enviarJson('PUT', {
            idEmpresa: empresa,
            servidorId,
            metricas: metricasLote
        }));
        await carregarMetricas();
        estadoAlertas.textContent = `${resposta.mensagem} ${resposta.configuracoesAtualizadas} configuração(ões) atualizada(s).`;
        estadoAlertas.classList.remove('is-erro');
        if (mensagemDestino) mensagemDestino.textContent = 'Limites salvos.';
    }

    servidorAlertas.addEventListener('change', desenharAlertas);
    buscaAlerta.addEventListener('input', desenharAlertas);
    listaAlertas.addEventListener('input', evento => {
        const formulario = evento.target.closest('form[data-alerta-chave]');
        if (!formulario) return;
        const metrica = metricasAlertas.find(m => m.id === Number(formulario.dataset.idMetrica));
        const rascunho = rascunhosAlertas.get(formulario.dataset.alertaChave);
        if (evento.target.name === 'limiteMinimo') rascunho.minimo = evento.target.value;
        if (evento.target.name === 'limiteMaximo') rascunho.maximo = evento.target.value;
        if (evento.target.name === 'selecionarMetrica') rascunho.selecionada = evento.target.checked;
        atualizarPreviaAlerta(formulario, metrica);
    });
    listaAlertas.addEventListener('click', evento => {
        if (!evento.target.closest('[data-limites-limpar]') || !SG.pode('configurar')) return;
        const formulario = evento.target.closest('form[data-alerta-chave]');
        formulario.elements.limiteMinimo.value = '';
        formulario.elements.limiteMaximo.value = '';
        const rascunho = rascunhosAlertas.get(formulario.dataset.alertaChave);
        rascunho.minimo = '';
        rascunho.maximo = '';
        atualizarPreviaAlerta(formulario, metricasAlertas.find(m => m.id === Number(formulario.dataset.idMetrica)));
    });
    listaAlertas.addEventListener('submit', async evento => {
        evento.preventDefault();
        if (!SG.pode('configurar')) return;
        const formulario = evento.target;
        if (formulario.dataset.lote === 'true') return;
        const metrica = metricasAlertas.find(m => m.id === Number(formulario.dataset.idMetrica) &&
            m.servidorId === Number(servidorAlertas.value));
        atualizarPreviaAlerta(formulario, metrica);
        if (!formulario.reportValidity()) return;
        const mensagem = formulario.querySelector('.alerta-mensagem');
        mensagem.textContent = 'Salvando limites…';
        try {
            const rascunho = rascunhosAlertas.get(formulario.dataset.alertaChave);
            await aplicarLimites(metrica.servidorId, [{
                idMetrica: metrica.id,
                limiteMinimo: numeroLimite(rascunho.minimo),
                limiteMaximo: numeroLimite(rascunho.maximo)
            }], mensagem);
        } catch (erro) {
            mensagem.classList.add('is-erro');
            mensagem.textContent = erro.message || 'Não foi possível salvar os limites.';
        }
    });
    botaoSalvarLote.addEventListener('click', async () => {
        if (!SG.pode('configurar')) return;
        const formularios = [...listaAlertas.querySelectorAll('form[data-lote="true"]')];
        const selecionados = formularios.filter(formulario => formulario.elements.selecionarMetrica.checked);
        if (!selecionados.length) {
            estadoAlertas.textContent = 'Marque ao menos uma métrica para aplicar o lote.';
            return;
        }
        for (const formulario of selecionados) {
            const metrica = metricasAlertas.find(m => m.id === Number(formulario.dataset.idMetrica));
            atualizarPreviaAlerta(formulario, metrica);
            if (!formulario.reportValidity()) return;
        }
        botaoSalvarLote.disabled = true;
        botaoSalvarLote.textContent = 'Salvando lote…';
        try {
            const lote = selecionados.map(formulario => {
                const rascunho = rascunhosAlertas.get(formulario.dataset.alertaChave);
                return {
                    idMetrica: Number(formulario.dataset.idMetrica),
                    limiteMinimo: numeroLimite(rascunho.minimo),
                    limiteMaximo: numeroLimite(rascunho.maximo)
                };
            });
            await aplicarLimites(null, lote);
        } catch (erro) {
            estadoAlertas.classList.add('is-erro');
            estadoAlertas.textContent = erro.message || 'Não foi possível salvar o lote de limites.';
        } finally {
            botaoSalvarLote.disabled = false;
            desenharAlertas();
        }
    });

    function abrirMetrica(metrica, origem) {
        const editando = metrica != null;
        if (editando ? !SG.pode('editar') : !SG.pode('criar')) return;

        const atual = editando
            ? metrica
            : { unidade: '%', intervalo: 15, ativa: true, tipoComponente: 'CPU' };
        if (!atual) return;

        // garante que a unidade/intervalo atuais existam nas opções do select
        const unidades = UNIDADES.includes(atual.unidade) ? UNIDADES : [...UNIDADES, atual.unidade];
        const intervalos = INTERVALOS.includes(atual.intervalo)
            ? INTERVALOS
            : [...INTERVALOS, atual.intervalo].sort((a, b) => a - b);

        SGModal.formulario({
            titulo: editando ? 'Editar métrica' : 'Adicionar métrica',
            subtitulo: editando
                ? 'Ajuste a unidade, o intervalo e o estado da coleta.'
                : 'Cadastre uma nova métrica para ser coletada.',
            confirmar: editando ? 'Salvar alterações' : 'Adicionar métrica',
            icone: editando ? 'save' : 'plus',
            gatilho: origem,
            valores: { ...atual, intervalo: String(atual.intervalo) },
            campos: [
                { tipo: 'texto', nome: 'nome', rotulo: 'Nome da métrica', placeholder: 'Ex.: Uso de CPU', max: 40, erro: 'Informe o nome da métrica.' },
                {
                    tipo: 'linha',
                    campos: [
                        { tipo: 'select', nome: 'unidade', rotulo: 'Unidade', opcoes: unidades.map((u) => ({ valor: u, texto: u === '%' ? '% (porcentagem)' : u })) },
                        { tipo: 'select', nome: 'intervalo', rotulo: 'Intervalo de coleta', opcoes: intervalos.map((s) => ({ valor: String(s), texto: formatarIntervalo(s) })) }
                    ]
                },
                {
                    tipo: 'select',
                    nome: 'tipoComponente',
                    rotulo: 'Tipo de Componente (Ícone)',
                    opcoes: [
                        { valor: 'CPU', texto: 'CPU (Processador)' },
                        { valor: 'RAM', texto: 'Memória RAM' },
                        { valor: 'Armazenamento', texto: 'Disco / Armazenamento' },
                        { valor: 'Rede', texto: 'Tráfego de Rede' }
                    ]
                },
                { tipo: 'switch', nome: 'ativa', rotulo: 'Coleta ativa', descricao: 'Quando desligada, a métrica deixa de ser coletada.' }
            ],
            onSalvar(v) {
                const repetida = metricas.some((m) => m.id !== atual.id && normalizar(m.nome) === normalizar(v.nome));
                if (repetida) return 'Já existe uma métrica com esse nome.';

                const envio = obterEmpresa().then((empresa) => editando
                    ? chamar(`/config/metricas/${atual.id}`, enviarJson('PUT', {
                        idEmpresa: empresa,
                        idEquipamentoComponente: atual.idEquipamentoComponente,
                        nome: v.nome,
                        unidade: v.unidade,
                        intervalo: Number(v.intervalo),
                        ativa: v.ativa,
                        tipoComponente: v.tipoComponente
                    }))
                    : chamar('/config/metricas', enviarJson('POST', {
                        idEmpresa: empresa,
                        nome: v.nome,
                        unidade: v.unidade,
                        intervalo: Number(v.intervalo),
                        ativa: v.ativa,
                        tipoComponente: v.tipoComponente
                    })));

                concluirMetrica(envio, editando ? 'Métrica atualizada.' : 'Métrica adicionada.');
                return false;
            }
        });
    }

    function abrirLimiteRede(metrica, origem) {
        if (!metrica || !SG.pode('editar')) return;

        SGModal.formulario({
            titulo: 'Limite de perda de pacotes',
            subtitulo: metrica.servidor,
            confirmar: 'Salvar limite',
            gatilho: origem,
            valores: { limiteMaximo: metrica.limiteMaximo },
            campos: [{
                tipo: 'numero', nome: 'limiteMaximo', rotulo: 'Limite máximo (%)',
                min: 0, max: 100, step: 0.01, obrigatorio: false,
                dica: 'Deixe em branco para remover o limite.',
                erro: 'Informe um percentual entre 0 e 100.'
            }],
            onSalvar(valores) {
                const envio = obterEmpresa().then(empresa =>
                    chamar(`/config/metricas/${metrica.idConfiguracao}/limite-rede`, enviarJson('PUT', {
                        idEmpresa: empresa,
                        limiteMaximo: valores.limiteMaximo
                    }))
                );
                concluirMetrica(envio, 'Limite atualizado.');
                return false;
            }
        });
    }

    function removerMetrica(metrica, origem) {
        if (!metrica || !SG.pode('excluir')) return;

        SGModal.confirmar({
            titulo: 'Remover métrica?',
            texto: `A métrica <strong>${esc(metrica.nome)}</strong> deixará de ser coletada. Essa ação não pode ser desfeita.`,
            botao: 'Remover',
            gatilho: origem,
            onConfirmar() {
                const envio = chamar(`/config/metricas/${metrica.id}`, enviarJson('DELETE', {
                    idEquipamentoComponente: metrica.idEquipamentoComponente
                }));
                concluirMetrica(envio, 'Métrica removida.');
                return false;
            }
        });
    }

    listaM.addEventListener('click', (evento) => {
        const botao = evento.target.closest('[data-acao]');
        if (!botao) return;
        const idConfiguracao = Number(botao.closest('.linha-metrica').dataset.configuracao);
        const metrica = metricas.find(m => m.idConfiguracao === idConfiguracao);
        if (!metrica) return;
        if (botao.dataset.acao === 'limite-rede') abrirLimiteRede(metrica, botao);
        if (botao.dataset.acao === 'editar-metrica') abrirMetrica(metrica, botao);
        if (botao.dataset.acao === 'remover-metrica') removerMetrica(metrica, botao);
    });

    // ---------- Funcionários (ligados ao banco pela rota /config) ----------

    const PERFIS = {
        root:          { titulo: 'Root',          badge: 'badge-admin',    descricao: 'Equipe StreamGuard: visão e acesso a todas as empresas.' },
        administrador: { titulo: 'Administrador', badge: 'badge-admin',    descricao: 'Acesso total, inclusive a usuários e configurações.' },
        gerente:       { titulo: 'Gerente',       badge: 'badge-gerente',  descricao: 'Cadastra, vê e edita; acompanha métricas e alertas.' },
        comum:         { titulo: 'Usuário comum', badge: 'badge-comum',    descricao: 'Apenas visualiza as dashboards.' }
    };
    const ID_PERMISSAO = { root: 1, administrador: 2, gerente: 3, comum: 4 };
    const EH_ROOT = SG.perfil === 'root';
    const PERFIS_SELECIONAVEIS = EH_ROOT ? ['root', 'administrador', 'gerente', 'comum'] : ['administrador', 'gerente', 'comum'];

    const perfilDoBanco = (nome) => {
        const t = normalizar(String(nome || ''));
        if (t === 'root') return 'root';
        if (t === 'admin' || t === 'administrador') return 'administrador';
        if (t === 'gerente') return 'gerente';
        return 'comum';
    };

    let funcionarios = [];

    const painelF = document.getElementById('painel-funcionarios');
    const listaF = document.getElementById('lista-funcionarios');
    const buscaF = document.getElementById('busca-funcionario');
    const filtroPerfil = document.getElementById('filtro-perfil');
    const vazioF = painelF.querySelector('.sem-resultados');

    const iniciais = (nome) => {
        const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
        if (p.length === 0) return 'NU';
        return (p.length === 1 ? p[0].slice(0, 2) : p[0][0] + p[p.length - 1][0]).toUpperCase();
    };

    async function carregarFuncionarios() {
        try {
            const empresa = await obterEmpresa();
            const linhas = await chamar(`/config/funcionarios/${empresa}`);
            funcionarios = linhas.map((l) => ({
                id: l.id,
                nome: l.nome,
                email: l.email,
                cargo: l.cargo || '',
                ativo: Boolean(l.ativo),
                perfil: perfilDoBanco(l.permissao),
                fkPermissao: l.fk_permissao
            }));
            desenharFuncionarios();
        } catch (erro) {
            console.error('Erro ao carregar funcionários:', erro);
            SGModal.aviso(erro.message || 'Não foi possível carregar os funcionários.');
        }
    }

    function desenharFuncionarios() {
        listaF.innerHTML = funcionarios.map((f) => `
            <div class="linha linha-funcionario" data-id="${f.id}" data-perfil="${f.perfil}" data-status="${f.ativo ? 'ativo' : 'inativo'}">
                <div class="col-func">
                    <span class="avatar-sg">${esc(iniciais(f.nome))}</span>
                    <p class="item-nome">${esc(f.nome)}</p>
                </div>
                <div class="col-email">${esc(f.email)}</div>
                <div class="col-perfil"><span class="badge-perfil ${PERFIS[f.perfil].badge}">${PERFIS[f.perfil].titulo}</span></div>
                <div class="col-status"><span class="badge-status ${f.ativo ? 'badge-ativo' : 'badge-inativo'}">${f.ativo ? 'Ativo' : 'Inativo'}</span></div>
                <div class="col-acoes">
                    <button type="button" class="btn-sg btn-ghost" data-acao="ver-funcionario"><i class="fa-regular fa-eye"></i> Ver</button>
                    <button type="button" class="btn-sg btn-ghost" data-acao="editar-funcionario" data-perm="editar"><i class="fa-solid fa-pen"></i> Editar</button>
                    <button type="button" class="btn-sg btn-danger" data-acao="remover-funcionario" data-perm="excluir"><i class="fa-regular fa-trash-can"></i> Remover</button>
                </div>
            </div>`).join('');

        filtrarFuncionarios();
        resumirFuncionarios();
        SG.reaplicarPermissoes();
    }

    function resumirFuncionarios() {
        const ativos = funcionarios.filter((f) => f.ativo).length;
        definirResumo(painelF, 'total', funcionarios.length);
        definirResumo(painelF, 'ativos', ativos);
        definirResumo(painelF, 'inativos', funcionarios.length - ativos);
        definirResumo(painelF, 'niveis', new Set(funcionarios.map((f) => f.perfil)).size);
        definirResumo(painelF, 'rodape', `${funcionarios.length} funcionários • ${ativos} com acesso ativo`);
    }

    function filtrarFuncionarios() {
        const termo = normalizar(buscaF.value);
        const perfil = filtroPerfil.value;
        let visiveis = 0;
        listaF.querySelectorAll('.linha-funcionario').forEach((linha) => {
            const f = funcionarios.find((x) => x.id === Number(linha.dataset.id));
            if (!f) return;
            const mostrar = normalizar(`${f.nome} ${f.email}`).includes(termo) && (perfil === 'todos' || f.perfil === perfil);
            linha.hidden = !mostrar;
            if (mostrar) visiveis++;
        });
        vazioF.hidden = visiveis > 0;
    }

    if (EH_ROOT && !filtroPerfil.querySelector('option[value="root"]')) {
        filtroPerfil.insertAdjacentHTML('beforeend', '<option value="root">Root</option>');
    }

    buscaF.addEventListener('input', filtrarFuncionarios);
    filtroPerfil.addEventListener('change', filtrarFuncionarios);

    async function concluir(promessa, mensagemOk) {
        try {
            await promessa;
            SGModal.fechar();
            SGModal.aviso(mensagemOk);
            await carregarFuncionarios();
        } catch (erro) {
            erroNoModal(erro.message);
        }
    }

    function verFuncionario(id, origem) {
        const f = funcionarios.find((x) => x.id === id);
        if (!f) return;
        SGModal.ver({
            titulo: 'Detalhes do funcionário',
            subtitulo: 'Dados de acesso ao StreamGuard',
            gatilho: origem,
            destaque: { icone: `<b>${esc(iniciais(f.nome))}</b>`, cor: f.ativo ? 'verde' : '', titulo: f.nome, texto: f.email },
            itens: [
                { rotulo: 'Perfil', valor: PERFIS[f.perfil].titulo },
                { rotulo: 'Cargo', valor: f.cargo },
                { rotulo: 'Acesso', tag: f.ativo ? 'Ativo' : 'Inativo', cor: f.ativo ? 'verde' : 'laranja' },
                { rotulo: 'O que pode fazer', valor: PERFIS[f.perfil].descricao, inteira: true }
            ],
            onEditar: (gatilho) => abrirFuncionario(id, gatilho),
            onExcluir: (gatilho) => removerFuncionario(id, gatilho)
        });
    }

    function abrirFuncionario(id, origem) {
        const editando = id != null;
        if (editando ? !SG.pode('editar') : !SG.pode('criar')) return;

        const atual = editando
            ? funcionarios.find((f) => f.id === id)
            : { perfil: 'comum', ativo: true, cargo: '' };
        if (!atual) return;

        const campos = [
            { tipo: 'texto', nome: 'nome', rotulo: 'Nome completo', placeholder: 'Ex.: Maria Oliveira', max: 60, erro: 'Informe o nome do funcionário.' },
            { tipo: 'email', nome: 'email', rotulo: 'E-mail', placeholder: 'nome@streamco.com.br', erro: 'Informe um e-mail válido.' },
            { tipo: 'texto', nome: 'cargo', rotulo: 'Cargo', placeholder: 'Ex.: Analista de TI', max: 50, obrigatorio: false }
        ];
        if (!editando) {
            campos.push({
                tipo: 'texto', nome: 'senha', rotulo: 'Senha inicial', placeholder: 'Mínimo de 8 caracteres', max: 60,
                validar: (v) => String(v).length >= 8, erro: 'A senha precisa ter pelo menos 8 caracteres.'
            });
        }
        campos.push(
            { tipo: 'perfil', nome: 'perfil', rotulo: 'Perfil', opcoes: PERFIS_SELECIONAVEIS.map((valor) => ({ valor, titulo: PERFIS[valor].titulo, descricao: PERFIS[valor].descricao })) }
        );
        // sem esse campo o formulário não devolvia "ativo" e a edição desativava o usuário
        if (editando) {
            campos.push({ tipo: 'switch', nome: 'ativo', rotulo: 'Acesso ativo', descricao: 'Quando desligado, o funcionário não consegue entrar no StreamGuard.' });
        }

        SGModal.formulario({
            titulo: editando ? 'Editar funcionário' : 'Adicionar funcionário',
            subtitulo: editando ? 'Atualize os dados, o perfil ou o acesso.' : 'Defina os dados de acesso e o nível de perfil.',
            confirmar: editando ? 'Salvar alterações' : 'Adicionar funcionário',
            icone: editando ? 'save' : 'user-plus',
            gatilho: origem,
            valores: atual,
            campos,
            onSalvar(v) {
                const repetido = funcionarios.some((f) => f.id !== id && f.email.toLowerCase() === v.email.toLowerCase());
                if (repetido) return 'Já existe um funcionário com esse e-mail.';

                const idPermissao = ID_PERMISSAO[v.perfil] || (editando ? atual.fkPermissao : ID_PERMISSAO.comum);

                const envio = obterEmpresa().then((empresa) => editando
                    ? chamar(`/config/funcionarios/${id}`, enviarJson('PUT', {
                        idEmpresa: empresa, nome: v.nome, email: v.email, cargo: v.cargo, idPermissao, ativo: v.ativo
                    }))
                    : chamar('/config/funcionarios', enviarJson('POST', {
                        idEmpresa: empresa, nome: v.nome, email: v.email, cargo: v.cargo, senha: v.senha, idPermissao
                    })));

                concluir(envio, editando ? 'Funcionário atualizado.' : 'Funcionário adicionado.');
                return false;
            }
        });

        const campoSenha = document.querySelector('.modal input[name="senha"]') || document.querySelector('input[name="senha"]');
        if (campoSenha) { campoSenha.type = 'password'; campoSenha.autocomplete = 'new-password'; }
    }

    function removerFuncionario(id, origem) {
        const f = funcionarios.find((x) => x.id === id);
        if (!f || !SG.pode('excluir')) return;
        if (id === ID_USUARIO) return SGModal.aviso('Você não pode remover o seu próprio usuário.');

        SGModal.confirmar({
            titulo: 'Remover funcionário?',
            texto: `O acesso de <strong>${esc(f.nome)}</strong> ao StreamGuard será removido. Essa ação não pode ser desfeita.`,
            botao: 'Remover',
            gatilho: origem,
            onConfirmar() {
                const envio = obterEmpresa().then((empresa) =>
                    chamar(`/config/funcionarios/${id}`, enviarJson('DELETE', { idEmpresa: empresa })));
                concluir(envio, 'Funcionário removido.');
                return false;
            }
        });
    }

    listaF.addEventListener('click', (evento) => {
        const botao = evento.target.closest('[data-acao]');
        if (!botao) return;
        const id = Number(botao.closest('.linha-funcionario').dataset.id);
        if (botao.dataset.acao === 'ver-funcionario') verFuncionario(id, botao);
        if (botao.dataset.acao === 'editar-funcionario') abrirFuncionario(id, botao);
        if (botao.dataset.acao === 'remover-funcionario') removerFuncionario(id, botao);
    });

    document.addEventListener('click', (evento) => {
        const botao = evento.target.closest('[data-modal]');
        if (!botao) return;
        if (botao.dataset.modal === 'adicionar-metrica') abrirMetrica(null, botao);
        if (botao.dataset.modal === 'adicionar-funcionario') abrirFuncionario(null, botao);
    });

    async function carregarToken() {
        if (SG.perfil !== 'admin') return;
        try {
            const dados = await chamar(`/perfil/${ID_USUARIO}`);
            document.getElementById('tokenValor').textContent = dados.codigo_empresa || 'Indisponível';
        } catch (erro) {
            document.getElementById('tokenValor').textContent = 'Indisponível';
        }
    }

    const botaoToken = document.getElementById('btnCopiarToken');
    if (botaoToken) {
        botaoToken.addEventListener('click', () => {
            const token = document.getElementById('tokenValor').textContent;
            navigator.clipboard.writeText(token)
                .then(() => SGModal.aviso('Token copiado!'))
                .catch(() => SGModal.aviso('Não foi possível copiar o token.'));
        });
    }

    carregarToken();
    carregarMetricas();
    carregarFuncionarios();
    abrirAba(location.hash.replace('#', '') || 'metricas');
})();
