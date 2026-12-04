// STREAMGUARD - DASHBOARD INDIVIDUAL
// Histórico Gold e estimativas financeiras consultados pelo backend.
// Os custos são projeções, não faturas reais da AWS.
(function () {
    'use strict';

    // CONFIGURAÇÕES GERAIS

    function $(id) {
        return document.getElementById(id);
    }

    function escaparHtml(texto) {
        return String(texto).replace(/[&<>"']/g, function (caractere) {
            const caracteres = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
            return caracteres[caractere];
        });
    }
    const COMPONENTES = ['CPU', 'RAM', 'Disco', 'Rede'];
    const CORES = { CPU: '#2de2c0', RAM: '#b095fc', Disco: '#66a8ff', Rede: '#f59a3d' };
    const LIMITES = { CPU: 85, RAM: 90, Disco: 85, Rede: 80 };

    // REGRAS GERENCIAIS
    const REGRAS = {
        CPU: {
            titulo: 'Avaliar capacidade de processamento',
            explicacao:
                'A utilização elevada pode reduzir a folga para picos de audiência, mas a causa precisa ser confirmada.',
            acao:
                'Solicitar análise técnica da recorrência dos picos e avaliar o custo de expandir ou redistribuir a capacidade.'
        },
        RAM: {
            titulo: 'Avaliar capacidade de memória',
            explicacao: 'Pouca folga de memória pode limitar o crescimento da operação.',
            acao:
                'Priorizar a análise com a equipe técnica e avaliar ampliação de capacidade se a pressão persistir.'
        },
        Disco: {
            titulo: 'Planejar expansão de armazenamento',
            explicacao: 'A ocupação elevada pode exigir revisão da capacidade para manter gravações e arquivos.',
            acao: 'Solicitar previsão de crescimento, revisar a retenção e comparar custos de expansão.'
        },
        Rede: {
            titulo: 'Avaliar capacidade de distribuição',
            explicacao: 'Tráfego elevado pode sinalizar necessidade de maior capacidade de entrega.',
            acao:
                'Validar o impacto com o analista e comparar os custos de ampliação da conectividade ou distribuição.'
        }
    };

    // CONFIGURAÇÕES FINANCEIRAS
    const BASE_CUSTOS = { servidores: 8, armazenamento: 1200, trafego: 4 };
    const ESTADO = { servidores: [], acoes: [], custos: null };
    let estadoOperacional = 'carregando';
    let simulacaoFinanceiraAtualizando = true;
    // FUNÇÕES AUXILIARES

    function classificar(fator) {
        if (fator >= 1) {
            return 'critico';
        } else if (fator >= 0.92) {
            return 'atencao';
        } else {
            return 'normal';
        }
    }

    function moedaReal(numero) {
        return new Intl.NumberFormat('pt-BR', {
            style: 'currency',
            currency: 'BRL',
            maximumFractionDigits: 0
        }).format(numero);
    }

    function moedaDolar(numero) {
        return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD' }).format(numero);
    }

    function moedaDolarPrecisa(numero) {
        return new Intl.NumberFormat('pt-BR', {
            style: 'currency',
            currency: 'USD',
            minimumFractionDigits: 4,
            maximumFractionDigits: 6
        }).format(numero);
    }

    function numeroFormatado(numero) {
        return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(numero);
    }

    // CLASSIFICAÇÃO DOS SERVIDORES

    function calcularPrioridade(servidor) {
        let componentePrincipal = 'CPU';
        let maiorFator = 0;
        for (let i = 0; i < COMPONENTES.length; i++) {
            let componente = COMPONENTES[i];
            let utilizacao = servidor[componente];
            let limite = LIMITES[componente];
            let fator = utilizacao / limite;
            if (fator > maiorFator) {
                maiorFator = fator;
                componentePrincipal = componente;
            }
        }
        return {
            c: componentePrincipal,
            value: servidor[componentePrincipal],
            factor: maiorFator,
            status: classificar(maiorFator)
        };
    }

    function prepararServidoresGold(metricas) {
        let grupos = {};
        for (let metrica of metricas) {
            let id = String(metrica.servidor_id);
            let tipo = metrica.tipo;
            let media = Number(metrica.media_amostral);
            let quantidade = Number(metrica.quantidade_amostras);
            if (
                metrica.media_amostral == null ||
                metrica.quantidade_amostras == null ||
                !Number.isFinite(media) ||
                !Number.isFinite(quantidade) ||
                quantidade <= 0
            ) {
                continue;
            }
            if (!grupos[id]) {
                grupos[id] = {};
            }
            if (!grupos[id][tipo]) {
                grupos[id][tipo] = { soma: 0, quantidade: 0, maximo: null, janelasAcimaLimite: 0 };
            }
            grupos[id][tipo].soma += media * quantidade;
            grupos[id][tipo].quantidade += quantidade;
            // Obtém o maior valor registrado na janela.
            let maximo = metrica.maximo == null ? null : Number(metrica.maximo);
            if (maximo !== null && Number.isFinite(maximo)) {
                if (
                    grupos[id][tipo].maximo === null || maximo > grupos[id][tipo].maximo
                ) {
                    grupos[id][tipo].maximo = maximo;
                }
                // Verifica se houve pico acima do limite.
                let limite = null;
                if (tipo === 'USO_CPU') {
                    limite = LIMITES.CPU;
                } else if (tipo === 'USO_RAM') {
                    limite = LIMITES.RAM;
                } else if (tipo === 'USO_DISCO') {
                    limite = LIMITES.Disco;
                }
                if (limite !== null && maximo >= limite) {
                    grupos[id][tipo].janelasAcimaLimite++;
                }
            }
        }
        let servidores = [];
        for (let id in grupos) {
            let metricasServidor = grupos[id];
            function calcularMedia(tipo) {
                let metrica = metricasServidor[tipo];
                if (!metrica || metrica.quantidade === 0) {
                    return null;
                }
                return metrica.soma / metrica.quantidade;
            }
            function calcularPico(tipo) {
                let metrica = metricasServidor[tipo];
                if (!metrica) {
                    return null;
                }
                return metrica.maximo;
            }
            function contarJanelasAcimaLimite(tipo) {
                let metrica = metricasServidor[tipo];
                if (!metrica) {
                    return 0;
                }
                return metrica.janelasAcimaLimite;
            }
            let cpu = calcularMedia('USO_CPU');
            let ram = calcularMedia('USO_RAM');
            let disco = calcularMedia('USO_DISCO');
            let envioRede = calcularMedia('TAXA_ENVIO_REDE');
            let capacidadeRede = calcularMedia('CAPACIDADE_REDE');
            // CPU, RAM e disco são necessários para a análise.
            if (
                cpu === null || ram === null || disco === null
            ) {
                console.warn('Métricas incompletas para o servidor:', id);
                continue;
            }
            // A rede só pode ser calculada quando existe capacidade informada.
            let rede = null;
            if (
                envioRede !== null && capacidadeRede !== null && capacidadeRede > 0
            ) {
                rede = envioRede / capacidadeRede * 100;
            }
            let servidor = {
                id: 'srv-' + id,
                role: 'Servidor monitorado',
                CPU: Math.round(cpu),
                RAM: Math.round(ram),
                Disco: Math.round(disco),
                Rede: rede === null ? null : Math.round(rede),
                picos: {
                    CPU: calcularPico('USO_CPU'),
                    RAM: calcularPico('USO_RAM'),
                    Disco: calcularPico('USO_DISCO')
                },
                janelasAcimaLimite: {
                    CPU: contarJanelasAcimaLimite('USO_CPU'),
                    RAM: contarJanelasAcimaLimite('USO_RAM'),
                    Disco: contarJanelasAcimaLimite('USO_DISCO')
                }
            };
            servidor.risk = calcularPrioridade(servidor);
            servidores.push(servidor);
        }
        servidores.sort(function (a, b) { return b.risk.factor - a.risk.factor; });
        return servidores;
    }

    // INDICADORES EXECUTIVOS

    function obterServidoresGold() {
        return ESTADO.servidores.filter(function (servidor) {
            return servidor.picos && servidor.janelasAcimaLimite;
        });
    }

    function componenteComRisco(servidor, componente) {
        return servidor.janelasAcimaLimite[componente] > 0 || servidor[componente] >= LIMITES[componente];
    }

    function atualizarResumo() {
        // Considera somente servidores com métricas Gold.
        let servidoresGold = obterServidoresGold();
        if (servidoresGold.length === 0) {
            $('kpiRisk').textContent = '—';
            if (estadoOperacional === 'sem-dados') {
                $('kpiRiskNote').textContent = 'Nenhuma métrica completa no período';
                $('noticeTitle').textContent = 'Sem dados operacionais';
                $('noticeDesc').textContent = 'Não foi possível confirmar a presença ou ausência de riscos neste período.';
            } else if (estadoOperacional === 'indisponivel') {
                $('kpiRiskNote').textContent = 'Histórico operacional indisponível';
                $('noticeTitle').textContent = 'Não foi possível avaliar os riscos';
                $('noticeDesc').textContent = 'Verifique o acesso e a disponibilidade do histórico operacional.';
            } else {
                $('kpiRiskNote').textContent = 'Consultando o período selecionado';
                $('noticeTitle').textContent = 'Aguardando histórico operacional';
                $('noticeDesc').textContent = 'Os riscos serão avaliados após a atualização dos dados.';
            }
            return;
        }
        let servidoresComAlertas = 0;
        let riscoComputacao = false;
        let riscoArmazenamento = false;
        let componentes = ['CPU', 'RAM', 'Disco'];
        for (let servidor of servidoresGold) {
            let servidorComRisco = false;
            for (let componente of componentes) {
                if (componenteComRisco(servidor, componente)) {
                    servidorComRisco = true;
                    if (componente === 'CPU' || componente === 'RAM') {
                        riscoComputacao = true;
                    }
                    if (componente === 'Disco') {
                        riscoArmazenamento = true;
                    }
                }
            }
            if (servidorComRisco) {
                servidoresComAlertas++;
            }
        }
        let alternativas = 0;
        if (riscoComputacao) {
            alternativas++;
        }
        if (riscoArmazenamento) {
            alternativas++;
        }
        $('kpiRisk').textContent = servidoresComAlertas + ' de ' + servidoresGold.length;
        $('kpiRiskNote').textContent =
            servidoresComAlertas + ' servidor(es) em atenção de ' +
            servidoresGold.length + ' analisados no período.';
        if (alternativas > 0) {
            $('noticeTitle').textContent = alternativas + ' investimento(s) a avaliar';
            $('noticeDesc').textContent =
                servidoresComAlertas +
                ' servidor(es) apresentaram alertas históricos. ' +
                'Consulte as decisões sugeridas e avalie o impacto financeiro.';
        } else {
            $('noticeTitle').textContent = 'Nenhum alerta operacional identificado';
            $('noticeDesc').textContent =
                'As métricas disponíveis não indicaram ultrapassagens ' +
                'dos limites de CPU, RAM ou disco no período.';
        }
    }

    // INTEGRAÇÃO FINANCEIRA COM O BACKEND
    let temporizadorFinanceiro;
    let versaoFinanceira = 0;
    let tarifasAwsCarregadas = false;
    let regiaoTarifasAws = '';
    let comparacoesFinanceiras = null;
    let mensagemComparacoesFinanceiras = 'Calculando impacto financeiro da alternativa...';

    function obterConfiguracaoFinanceira() {
        return {
            orcamentoMensal: valorCampo('orcamentoMensal'),
            crescimentoMensal: valorCampo('crescimentoMensal'),
            rateioCpu: valorCampo('rateioCpu'),
            distribuicaoOrcamento: {
                CPU: valorCampo('pctCpu'),
                RAM: valorCampo('pctRam'),
                Disco: valorCampo('pctDisco'),
                Rede: valorCampo('pctRede')
            }
        };
    }
    // Guarda a configuração separadamente para cada empresa neste navegador.

    function chaveOrcamentoGerencial() {
        let empresaId = identificadorEmpresaGerencial();
        if (!empresaId) {
            return null;
        }
        return 'streamguard_orcamento_gerencial_' + empresaId;
    }

    function chavePlanoGerencial() {
        let empresaId = identificadorEmpresaGerencial();
        if (!empresaId) {
            return null;
        }
        return 'streamguard:painel-gestor:acoes:v1:' + empresaId;
    }

    function identificadorEmpresaGerencial() {
        let codigoEmpresa = window.SG && window.SG.empresa
            ? window.SG.empresa.codigo
            : null;
        let empresaId = Number(codigoEmpresa || sessionStorage.getItem('ID_EMPRESA'));
        if (!Number.isSafeInteger(empresaId) || empresaId <= 0) {
            return null;
        }
        return String(empresaId);
    }

    function salvarOrcamentoLocal() {
        try {
            let chave = chaveOrcamentoGerencial();
            if (!chave) {
                return;
            }
            localStorage.setItem(chave, JSON.stringify(obterConfiguracaoFinanceira()));
        } catch (erro) {
            console.error('Não foi possível salvar o orçamento:', erro);
        }
    }

    // TRATAMENTO DE PARÂMETROS FINANCEIROS

    function mostrarErroParametrosFinanceiros(mensagem) {
        simulacaoFinanceiraAtualizando = false;
        $('statusFinanceiro').textContent = mensagem;
        $('kpiCost').textContent = '—';
        $('kpiCostNote').textContent = 'Simulação indisponível';
        $('billingUsd').textContent = 'Simulação indisponível';
        $('kpiMain').textContent = '—';
        $('kpiMainNote').textContent = 'Corrija os parâmetros financeiros';
        $('kpiBudget').textContent = '—';
        $('kpiBudget').closest('.cartao-indicador').classList.remove('alerta-orcamento');
        $('billingBase').textContent = '—';
        $('billingDelta').textContent = '—';
        $('billingDeltaPct').textContent = 'Comparação indisponível';
        $('billingEvaluation').textContent = 'Corrija os parâmetros para calcular o impacto financeiro.';
        // Limpa a composição financeira.
        $('billingStack').innerHTML = '';
        $('billingRows').textContent = 'Composição indisponível. Corrija os parâmetros.';
        $('custosComponentes').innerHTML = '';
        $('insightsFinanceiros').innerHTML = '';
        $('orcamentoSituacao').textContent = 'Corrija os parâmetros financeiros.';
        $('orcamentoSituacao').style.color = 'var(--muted)';
        $('orcamentoProgresso').value = 0;
        $('previsaoMensal').textContent = 'Previsão indisponível. Corrija os parâmetros.';
        $('forecastBars').textContent = 'Comparação indisponível. Corrija os parâmetros.';
        mensagemComparacoesFinanceiras = 'Corrija os parâmetros financeiros para comparar as alternativas.';
        comparacoesFinanceiras = null;
        atualizarDecisoes();
        atualizarEstadoRelatorio();
    }
    // Evita fazer uma requisição a cada tecla digitada.

    function agendarSimulacaoFinanceira() {
        versaoFinanceira++;
        simulacaoFinanceiraAtualizando = true;
        if (ESTADO.custos) {
            ESTADO.custos.api = null;
        }
        // Invalida as comparações anteriores.
        comparacoesFinanceiras = null;
        mensagemComparacoesFinanceiras = 'Calculando impacto financeiro da alternativa...';
        atualizarDecisoes();
        atualizarResumoCenarioFinanceiro();
        atualizarEstadoRelatorio();
        let versaoAtual = versaoFinanceira;
        clearTimeout(temporizadorFinanceiro);
        let configuracao = obterConfiguracaoFinanceira();
        let distribuicao = configuracao.distribuicaoOrcamento;
        let soma = distribuicao.CPU + distribuicao.RAM + distribuicao.Disco + distribuicao.Rede;
        if (Math.abs(soma - 100) > 0.001) {
            mostrarErroParametrosFinanceiros(
                'A distribuição precisa somar 100%. Soma atual: ' +
                numeroFormatado(soma) + '%.'
            );
            return;
        }
        if (configuracao.crescimentoMensal > 100 || configuracao.rateioCpu > 100) {
            mostrarErroParametrosFinanceiros('O crescimento mensal e o rateio da CPU devem estar entre 0% e 100%.');
            return;
        }
        temporizadorFinanceiro = setTimeout(function () { enviarSimulacaoFinanceira(versaoAtual); }, 350);
    }

    // COMPARAÇÃO COM A CONFIGURAÇÃO DE REFERÊNCIA
    // Compartilha o transporte HTTP; cada chamada mantém sua validação e controle de versão.

    async function consultarSimulacao(dados) {
        let resposta = await fetch('/gestor/simular', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(dados)
        });
        let resultado = await resposta.json();
        return { resposta, resultado };
    }

    async function atualizarReferenciaFinanceira(dados, resultado, versaoAtual) {
        let dadosReferencia = {
            ...dados,
            servidores: BASE_CUSTOS.servidores,
            armazenamentoGb: BASE_CUSTOS.armazenamento,
            trafegoSaidaGb: BASE_CUSTOS.trafego * 1024
        };
        try {
            let { resposta, resultado: referencia } = await consultarSimulacao(dadosReferencia);
            // Ignora resultados de simulações anteriores.
            if (versaoAtual !== versaoFinanceira) {
                return;
            }
            if (!resposta.ok) {
                throw new Error(referencia.mensagem || 'Erro ao calcular referência.');
            }
            let custoReferencia = Number(referencia.custoTotal);
            let custoAtual = Number(resultado.custoTotal);
            if (
                !Number.isFinite(custoReferencia) ||
                !Number.isFinite(custoAtual) ||
                custoReferencia < 0 ||
                custoAtual < 0
            ) {
                throw new Error('Valores financeiros inválidos.');
            }
            let diferenca = custoAtual - custoReferencia;
            let percentual = 0;
            if (custoReferencia > 0) {
                percentual = diferenca / custoReferencia * 100;
            }
            $('billingBase').textContent = moedaReal(custoReferencia);
            let sinal = '';
            if (diferenca > 0) {
                sinal = '+';
            } else if (diferenca < 0) {
                sinal = '−';
            }
            $('billingDelta').textContent = sinal + moedaReal(Math.abs(diferenca));
            if (custoReferencia > 0) {
                $('billingDeltaPct').textContent =
                    sinal +
                    numeroFormatado(Math.abs(percentual)) +
                    '% em relação à referência';
            } else {
                $('billingDeltaPct').textContent = 'Sem referência para calcular o percentual';
            }
            if (diferenca > 0) {
                $('billingDelta').style.color = 'var(--orange)';
                $('billingEvaluation').innerHTML = `
                <strong>Impacto financeiro:</strong>
                a configuração atual custa
                ${moedaReal(diferenca)} a mais por mês
                que a configuração de referência.
            `;
            } else if (diferenca < 0) {
                $('billingDelta').style.color = 'var(--mint)';
                $('billingEvaluation').innerHTML = `
                <strong>Impacto financeiro:</strong>
                a configuração atual apresenta
                uma redução estimada de
                ${moedaReal(Math.abs(diferenca))} por mês.
            `;
            } else {
                $('billingDelta').style.color = 'var(--mint)';
                $('billingEvaluation').innerHTML = `
                <strong>Referência financeira:</strong>
                a configuração atual possui o mesmo
                custo estimado da referência.
            `;
            }
        } catch (erro) {
            if (versaoAtual !== versaoFinanceira) {
                return;
            }
            $('billingBase').textContent = '—';
            $('billingDelta').textContent = '—';
            $('billingDeltaPct').textContent = 'Comparação indisponível';
            $('billingEvaluation').textContent = 'Não foi possível comparar as configurações.';
            console.error('Erro na referência financeira:', erro.message);
        }
    }

    // GRÁFICO DE EXPANSÃO CALCULADO PELO NODE.JS

    async function atualizarGraficoExpansao(dados, resultadoAtual, versaoAtual) {
        let extra = valorCampo('extraNodes');
        let expansao = Math.min(6, extra + 2);
        let nomeExpansao = 'Expandir (+' + expansao + ')';
        if (expansao === extra) {
            nomeExpansao = 'Limite do simulador (+' + expansao + ')';
        }
        let opcoes = [
            {
                quantidade: 0,
                nome: 'Manter capacidade de referência',
                cor: 'var(--blue)'
            },
            {
                quantidade: extra,
                nome: 'Sua escolha (+' + extra + ')',
                cor: 'var(--mint)'
            },
            {
                quantidade: expansao,
                nome: nomeExpansao,
                cor: 'var(--orange)'
            }
        ];
        let valores = [];
        try {
            for (let opcao of opcoes) {
                let custo;
                // Reutiliza o cálculo atual quando possível.
                if (opcao.quantidade === extra) {
                    custo = Number(resultadoAtual.custoTotal);
                } else {
                    let dadosCenario = { ...dados, servidores: BASE_CUSTOS.servidores + opcao.quantidade };
                    let { resposta, resultado } = await consultarSimulacao(dadosCenario);
                    // Ignora respostas de simulações antigas.
                    if (versaoAtual !== versaoFinanceira) {
                        return;
                    }
                    if (!resposta.ok) {
                        throw new Error(resultado.mensagem || 'Falha ao calcular cenário.');
                    }
                    custo = Number(resultado.custoTotal);
                }
                if (!Number.isFinite(custo) || custo < 0) {
                    throw new Error('Custo de cenário inválido.');
                }
                valores.push(custo);
            }
            if (versaoAtual !== versaoFinanceira) {
                return;
            }
            let maior = Math.max(...valores) * 1.06;
            let grafico = '';
            for (let i = 0; i < opcoes.length; i++) {
                let altura = 0;
                if (maior > 0) {
                    altura = valores[i] / maior * 100;
                }
                grafico += `
                <div class="coluna-projecao">

                    <label>${opcoes[i].nome}</label>

                    <strong>
                        ${moedaReal(valores[i])}
                    </strong>

                    <div class="area-barra-projecao">

                        <div
                            class="barra-projecao"
                            style="
                                height: ${altura.toFixed(1)}%;
                                background: ${opcoes[i].cor};
                            "
                        ></div>

                    </div>

                    <small>
                        ${BASE_CUSTOS.servidores + opcoes[i].quantidade}
                        nós • mesmos volumes
                    </small>

                </div>
            `;
            }
            $('forecastBars').innerHTML = grafico;
        } catch (erro) {
            if (versaoAtual !== versaoFinanceira) {
                return;
            }
            $('forecastBars').textContent = 'Comparação de cenários indisponível.';
            console.error('Erro no gráfico de expansão:', erro.message);
        }
    }

    async function compararCustosDasDecisoes(dadosBase, resultadoBase, versaoAtual) {
        let alternativas = [
            {
                chave: 'CPU',
                descricao: 'Adicionar 1 servidor'
            },
            {
                chave: 'Disco',
                descricao: 'Adicionar 100 GB de armazenamento'
            }
        ];
        let resultados = {};
        try {
            for (let alternativa of alternativas) {
                let dados = { ...dadosBase, distribuicaoOrcamento: { ...dadosBase.distribuicaoOrcamento } };
                if (alternativa.chave === 'CPU') {
                    dados.servidores += 1;
                } else if (alternativa.chave === 'Disco') {
                    dados.armazenamentoGb += 100;
                }
                let { resposta, resultado } = await consultarSimulacao(dados);
                // Evita utilizar respostas de simulações antigas.
                if (versaoAtual !== versaoFinanceira) {
                    return;
                }
                if (!resposta.ok) {
                    throw new Error(resultado.mensagem || 'Não foi possível calcular a alternativa.');
                }
                let custoAtual = Number(resultadoBase.custoTotal);
                let custoNovo = Number(resultado.custoTotal);
                let saldo = Number(resultado.saldo);
                let orcamento = Number(resultado.orcamentoTotal);
                if (
                    !Number.isFinite(custoAtual) ||
                    !Number.isFinite(custoNovo) ||
                    !Number.isFinite(saldo) ||
                    !Number.isFinite(orcamento)
                ) {
                    throw new Error('Não foi possível validar os valores financeiros.');
                }
                resultados[alternativa.chave] = {
                    descricao: alternativa.descricao,
                    custoAtual: custoAtual,
                    custoNovo: custoNovo,
                    diferenca: custoNovo - custoAtual,
                    saldo: saldo,
                    orcamento: orcamento
                };
            }
            if (versaoAtual !== versaoFinanceira) {
                return;
            }
            comparacoesFinanceiras = resultados;
            atualizarDecisoes();
        } catch (erro) {
            if (versaoAtual !== versaoFinanceira) {
                return;
            }
            comparacoesFinanceiras = null;
            mensagemComparacoesFinanceiras = 'Não foi possível calcular o impacto financeiro das alternativas.';
            atualizarDecisoes();
            console.error('Erro nas comparações financeiras:', erro.message);
        }
    }

    async function enviarSimulacaoFinanceira(versaoAtual) {
        let dados = obterConfiguracaoFinanceira();
        dados.servidores = BASE_CUSTOS.servidores + valorCampo('extraNodes');
        dados.horasMes = valorCampo('hours');
        dados.armazenamentoGb = valorCampo('storage');
        // O controle egress está em TB, enquanto a API recebe GB.
        dados.trafegoSaidaGb = valorCampo('egress') * 1024;
        dados.cambio = valorCampo('fx');
        // Rede e câmbio continuam sendo premissas configuradas pelo gestor.
        dados.precoRedeUsdGb = valorCampo('priceTraffic');
        $('statusFinanceiro').textContent = 'Calculando custos...';
        try {
            let { resposta, resultado } = await consultarSimulacao(dados);
            // Descarta respostas antigas quando o usuário altera os campos.
            if (versaoAtual !== versaoFinanceira) {
                return;
            }
            if (!resposta.ok) {
                throw new Error(resultado.mensagem || resultado.erro || 'Não foi possível calcular a simulação.');
            }
            exibirResultadoFinanceiro(resultado);
            ESTADO.custos.api = resultado;
            simulacaoFinanceiraAtualizando = false;
            atualizarEstadoRelatorio();
            atualizarReferenciaFinanceira(dados, resultado, versaoAtual);
            // Atualiza o gráfico de expansão utilizando o backend.
            atualizarGraficoExpansao(dados, resultado, versaoAtual);
            comparacoesFinanceiras = null;
            mensagemComparacoesFinanceiras = 'Calculando impacto financeiro da alternativa...';
            atualizarDecisoes();
            compararCustosDasDecisoes(dados, resultado, versaoAtual);
            let mensagem = 'Projeção financeira atualizada.';
            if (tarifasAwsCarregadas) {
                mensagem += ' Tarifas de computação e armazenamento consultadas; ' + 'transferência e câmbio são parâmetros do cenário.';
            }
            $('statusFinanceiro').textContent = mensagem;
        } catch (erro) {
            if (versaoAtual !== versaoFinanceira) {
                return;
            }
            console.error('Erro na simulação financeira:', erro);
            simulacaoFinanceiraAtualizando = false;
            $('forecastBars').textContent = 'Comparação de cenários indisponível.';
            $('kpiCost').textContent = '—';
            $('kpiCostNote').textContent = 'Simulação financeira indisponível';
            $('billingUsd').textContent = 'Simulação indisponível';
            $('billingBase').textContent = '—';
            $('billingDelta').textContent = '—';
            $('billingDeltaPct').textContent = 'Comparação indisponível';
            $('billingEvaluation').textContent = 'Não foi possível calcular a simulação.';
            $('kpiBudget').textContent = '—';
            $('kpiBudget').closest('.cartao-indicador').classList.remove('alerta-orcamento');
            $('orcamentoSituacao').textContent = 'Não foi possível calcular o orçamento.';
            $('orcamentoSituacao').style.color = 'var(--muted)';
            $('orcamentoProgresso').value = 0;
            // Limpa a composição financeira.
            $('billingStack').innerHTML = '';
            $('billingRows').textContent = 'Composição financeira indisponível.';
            $('kpiMain').textContent = '—';
            $('kpiMainNote').textContent = 'Não foi possível calcular o saldo';
            $('custosComponentes').innerHTML = '';
            $('insightsFinanceiros').innerHTML = '';
            $('previsaoMensal').innerHTML = `
    <p class="descricao-orcamento">
        Previsão indisponível.
        Verifique os parâmetros da simulação.
    </p>
`;
            $('statusFinanceiro').textContent = 'Não foi possível atualizar os custos: ' + erro.message;
            atualizarEstadoRelatorio();
        }
    }

    // COMPOSIÇÃO FINANCEIRA PELO BACKEND

    function atualizarComposicaoFinanceira(resultado) {
        let componentes = resultado.componentes;
        let total = Number(resultado.custoTotal);
        if (!Number.isFinite(total) || total < 0) {
            throw new Error('Valores da composição financeira inválidos.');
        }
        let categorias = [
            {
                nome: 'Processamento (CPU)',
                custo: Number(componentes.CPU.custo),
                cor: CORES.CPU
            },
            {
                nome: 'Memória (RAM)',
                custo: Number(componentes.RAM.custo),
                cor: CORES.RAM
            },
            {
                nome: 'Armazenamento',
                custo: Number(componentes.Disco.custo),
                cor: CORES.Disco
            },
            {
                nome: 'Rede / transferência',
                custo: Number(componentes.Rede.custo),
                cor: CORES.Rede
            }
        ];
        let barraHtml = '';
        let linhasHtml = '';
        for (let categoria of categorias) {
            if (!Number.isFinite(categoria.custo) || categoria.custo < 0) {
                throw new Error('Valores da composição financeira inválidos.');
            }
            let percentual = 0;
            if (total > 0) {
                percentual = categoria.custo / total * 100;
            }
            barraHtml += `
            <span
                class="segmento-custo"
                style="
                    width: ${percentual}%;
                    background: ${categoria.cor};
                "
                title="${categoria.nome}: ${moedaReal(categoria.custo)}"
            ></span>
        `;
            linhasHtml += `
            <div class="linha-custo">

                <span>
                    <i style="background: ${categoria.cor}"></i>
                    ${categoria.nome}
                </span>

                <strong>
                    ${moedaReal(categoria.custo)}
                </strong>

            </div>
        `;
        }
        $('billingStack').innerHTML = barraHtml;
        $('billingRows').innerHTML = linhasHtml;
    }

    function exibirResultadoFinanceiro(resultado) {
        if (!resultado.componentes) {
            throw new Error('Detalhamento financeiro temporariamente indisponível.');
        }
        let nomes = ['CPU', 'RAM', 'Disco', 'Rede'];
        let formatador = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
        let html = '';
        for (let i = 0; i < nomes.length; i++) {
            let nome = nomes[i];
            let componente = resultado.componentes[nome];
            if (!componente) {
                throw new Error('Custo indisponível para ' + nome + '.');
            }
            let custo = Number(componente.custo);
            let orcamento = Number(componente.orcamento);
            if (!Number.isFinite(custo) || !Number.isFinite(orcamento)) {
                throw new Error('Não foi possível validar os valores financeiros.');
            }
            let situacao = componente.situacao ||
                (custo > orcamento ? 'Acima do orçamento' : 'Dentro do orçamento');
            html += `
                <div class="item-financeiro">
                    <strong>${nome}</strong>
                    <p>Custo estimado: ${formatador.format(custo)}</p>
                    <p>Orçamento: ${formatador.format(orcamento)}</p>
                    <small>${escaparHtml(situacao)}</small>
                </div>
            `;
        }
        $('custosComponentes').innerHTML = html;
        atualizarComposicaoFinanceira(resultado);
        let insights = Array.isArray(resultado.insights) ? resultado.insights : [];
        let insightsHtml = '';
        for (let i = 0; i < insights.length; i++) {
            let insight = insights[i];
            let texto = typeof insight === 'string'
                ? insight
                : (insight.mensagem || insight.descricao || 'Revisar custo estimado.');
            insightsHtml += `
                <div class="insight-financeiro">${escaparHtml(texto)}</div>
            `;
        }
        if (insights.length === 0) {
            insightsHtml = `
                <div class="insight-financeiro">
                    Nenhum componente ultrapassou o limite financeiro informado.
                </div>
            `;
        }
        $('insightsFinanceiros').innerHTML = insightsHtml;
        let custoTotal = Number(resultado.custoTotal);
        if (Number.isFinite(custoTotal)) {
            $('kpiCost').textContent = moedaReal(custoTotal);
            $('kpiCostNote').textContent = 'Conforme o cenário selecionado';
            // Converte para dólares usando o câmbio da simulação.
            let cambio = valorCampo('fx');
            if (cambio > 0) {
                $('billingUsd').textContent =
                    moedaDolar(custoTotal / cambio) +
                    ' • câmbio assumido R$ ' +
                    numeroFormatado(cambio);
            } else {
                $('billingUsd').textContent = 'Câmbio inválido';
            }
        }
        let orcamentoTotal = Number(resultado.orcamentoTotal);
        let saldo = Number(resultado.saldo);
        if (
            Number.isFinite(orcamentoTotal) && Number.isFinite(saldo) && orcamentoTotal > 0
        ) {
            $('kpiMain').textContent = moedaReal(saldo);
            if (saldo >= 0) {
                $('kpiMainNote').textContent = 'Disponível após os custos projetados';
            } else {
                $('kpiMainNote').textContent = 'Custos projetados acima do orçamento';
            }
        } else {
            $('kpiMain').textContent = '—';
            $('kpiMainNote').textContent = 'Defina um orçamento mensal válido';
        }
        if (Number.isFinite(orcamentoTotal) && Number.isFinite(saldo) && orcamentoTotal > 0) {
            let percentual = custoTotal / orcamentoTotal * 100;
            $('kpiBudget').textContent = numeroFormatado(percentual) + '%';
            $('kpiBudget').closest('.cartao-indicador').classList.toggle('alerta-orcamento', percentual >= 100);
            $('orcamentoProgresso').value = Math.min(percentual, 100);
            let situacao = 'Infraestrutura dentro do orçamento.';
            let cor = 'var(--mint)';
            if (percentual >= 100) {
                situacao = 'Atenção: orçamento excedido.';
                cor = 'var(--pink)';
            } else if (percentual >= 80) {
                situacao = 'Atenção: orçamento próximo do limite.';
                cor = 'var(--orange)';
            }
            $('orcamentoSituacao').textContent = situacao;
            $('orcamentoSituacao').style.color = cor;
        }
        else {
            $('kpiBudget').textContent = '—';
            $('kpiBudget').closest('.cartao-indicador').classList.remove('alerta-orcamento');
            $('orcamentoSituacao').textContent = 'Defina um orçamento mensal válido.';
            $('orcamentoSituacao').style.color = 'var(--muted)';
            $('orcamentoProgresso').value = 0;
        }
        if (!Array.isArray(resultado.previsoes) || resultado.previsoes.length !== 3) {
            throw new Error('Previsão temporariamente indisponível.');
        }
        let htmlPrevisao = '';
        for (let previsao of resultado.previsoes) {
            let mes = Number(previsao.mes);
            let custo = Number(previsao.custo);
            if (
                ![1, 2, 3].includes(mes) || !Number.isFinite(custo) || custo < 0
            ) {
                throw new Error('Não foi possível validar a previsão.');
            }
            let aviso = '';
            if (orcamentoTotal > 0 && custo > orcamentoTotal) {
                aviso = 'Acima do orçamento';
            }
            htmlPrevisao += `
        <div class="mes-projetado">

            <span>Mês ${mes}</span>

            <strong>${moedaReal(custo)}</strong>

            <small>${aviso}</small>

        </div>
    `;
        }
        $('previsaoMensal').innerHTML = htmlPrevisao;
        if (ESTADO.custos && ESTADO.custos.planejamento) {
            ESTADO.custos.planejamento.previsoes = resultado.previsoes;
        }
    }

    function atualizarResumoCenarioFinanceiro() {
        let servidores = BASE_CUSTOS.servidores + valorCampo('extraNodes');
        let armazenamento = valorCampo('storage');
        let trafego = valorCampo('egress');
        let orcamento = valorCampo('orcamentoMensal');
        let crescimento = valorCampo('crescimentoMensal');
        let cambio = valorCampo('fx');
        let horas = valorCampo('hours');
        let tarifaEc2 = valorCampo('priceNode');
        let tarifaArmazenamento = valorCampo('priceStorage');
        let tarifaRede = valorCampo('priceTraffic');
        let configuracao = obterConfiguracaoFinanceira();
        let distribuicao = configuracao.distribuicaoOrcamento;
        let rateioCpu = valorCampo('rateioCpu');
        let origemTarifas = tarifasAwsCarregadas
            ? 'EC2/EBS consultadas no catálogo AWS' + (regiaoTarifasAws ? ' (' + regiaoTarifasAws + ')' : '')
            : 'consulta de tarifas AWS indisponível; valores de referência exibidos';
        $('scenarioResumo').textContent =
            'Referência: ' + BASE_CUSTOS.servidores + ' nós. ' +
            'Cenário simulado: ' + servidores + ' nós, ' +
            numeroFormatado(armazenamento) + ' GB e ' +
            numeroFormatado(trafego) + ' TB/mês. ' +
            'Orçamento: ' + moedaReal(orcamento) + '/mês; crescimento: ' +
            numeroFormatado(crescimento) + '% ao mês; câmbio: R$ ' +
            numeroFormatado(cambio) + '/USD; ' + numeroFormatado(horas) +
            ' horas/mês. Tarifas: EC2 ' + moedaDolarPrecisa(tarifaEc2) +
            '/nó/h, armazenamento ' + moedaDolar(tarifaArmazenamento) +
            '/GB-mês, rede ' + moedaDolar(tarifaRede) + '/GB. ' +
            'Rateio computacional: CPU ' + numeroFormatado(rateioCpu) +
            '% / RAM ' + numeroFormatado(100 - rateioCpu) + '%. ' +
            'Orçamento por componente: CPU ' + numeroFormatado(distribuicao.CPU) +
            '%, RAM ' + numeroFormatado(distribuicao.RAM) +
            '%, armazenamento ' + numeroFormatado(distribuicao.Disco) +
            '%, rede ' + numeroFormatado(distribuicao.Rede) + '%. ' +
            origemTarifas + '.';
    }

    async function carregarPrecosAws() {
        try {
            let resposta = await fetch('/gestor/precos');
            let precos = await resposta.json();
            if (!resposta.ok) {
                throw new Error(precos.mensagem || 'Tarifas temporariamente indisponíveis.');
            }
            let precoEc2 = Number(precos.instancia.usdPorHora);
            let precoEbs = Number(precos.armazenamento.usdPorGbMes);
            if (!Number.isFinite(precoEc2) || precoEc2 <= 0 || !Number.isFinite(precoEbs) || precoEbs <= 0) {
                throw new Error('Não foi possível validar as tarifas.');
            }
            $('priceNode').value = precoEc2;
            $('priceNode').step = '0.0001';
            $('priceStorage').value = precoEbs;
            // As tarifas de EC2 e EBS vêm do catálogo, não do formulário.
            $('priceNode').readOnly = true;
            $('priceStorage').readOnly = true;
            tarifasAwsCarregadas = true;
            regiaoTarifasAws = String(precos.regiao || '');
            $('precoAwsStatus').textContent =
                'Tarifas de computação e armazenamento consultadas para ' +
                (regiaoTarifasAws || 'a região configurada') +
                '. A transferência de dados continua sendo uma premissa editável.';
            atualizarResumoCenarioFinanceiro();
            atualizarBilling();
        } catch (erro) {
            tarifasAwsCarregadas = false;
            regiaoTarifasAws = '';
            console.warn('Não foi possível carregar tarifas AWS:', erro.message);
            $('precoAwsStatus').textContent =
                'Consulta de tarifas indisponível. Os valores no formulário são referências; confirme as tarifas antes de usar a projeção.';
            atualizarResumoCenarioFinanceiro();
        }
    }

    // INSIGHTS GERENCIAIS

    function atualizarDecisoes() {
        let lista = $('decisionList');
        // Considera somente servidores que vieram do Gold.
        let servidores = obterServidoresGold();
        if (servidores.length === 0) {
            if (estadoOperacional === 'sem-dados') {
                $('decisionSummary').textContent =
                    'Sem métricas completas no período: ainda não é possível recomendar investimentos.';
                lista.innerHTML = '<p>Sem dados suficientes para identificar riscos ou recomendar investimentos neste período.</p>';
            } else if (estadoOperacional === 'indisponivel') {
                $('decisionSummary').textContent =
                    'Histórico indisponível: as recomendações aguardam dados operacionais válidos.';
                lista.innerHTML = '<p>Histórico operacional indisponível. Tente consultar o período novamente.</p>';
            } else {
                $('decisionSummary').textContent =
                    'Aguardando análise do histórico operacional selecionado.';
                lista.innerHTML = '<p>Consultando histórico operacional.</p>';
            }
            atualizarEstadoRelatorio();
            return;
        }
        let grupos = [
            {
                titulo: 'Capacidade computacional',
                componentes: ['CPU', 'RAM'],
                chavePlano: 'CPU',
                risco: 'Pressão de processamento ou memória pode reduzir a folga para picos de audiência; confirme a causa e a recorrência com a equipe técnica.',
                alternativa: 'Investigar a distribuição de carga e comparar a configuração atual com a simulação de mais 1 nó.',
                acao: 'Investigar os picos e avaliar se a redistribuição de carga é suficiente antes de simular uma expansão.'
            },
            {
                titulo: 'Capacidade de armazenamento',
                componentes: ['Disco'],
                chavePlano: 'Disco',
                risco: 'Ocupação elevada pode reduzir a capacidade disponível para gravações e arquivos.',
                alternativa: 'Revisar retenção e crescimento previsto; comparar a configuração atual com mais 100 GB.',
                acao: 'Analisar a ocupação e o crescimento do armazenamento antes de simular uma ampliação.'
            }
        ];
        let html = '';
        let quantidadeDecisoes = 0;
        for (let grupo of grupos) {
            let evidencias = [];
            for (let servidor of servidores) {
                for (let componente of grupo.componentes) {
                    let media = servidor[componente];
                    let pico = servidor.picos[componente];
                    let janelas = servidor.janelasAcimaLimite[componente];
                    if (componenteComRisco(servidor, componente)) {
                        let texto = servidor.id + ' · ' + componente + ': média ' + numeroFormatado(media) + '%';
                        if (pico !== null && Number.isFinite(pico)) {
                            texto += ', pico ' + numeroFormatado(pico) + '%';
                        }
                        if (janelas > 0) {
                            texto += ' · ' + janelas + ' janela(s) com ultrapassagem do limite';
                        }
                        evidencias.push(escaparHtml(texto));
                    }
                }
            }
            // Não cria recomendações sem evidências.
            if (evidencias.length === 0) {
                continue;
            }
            quantidadeDecisoes++;
            let comparacao = comparacoesFinanceiras ? comparacoesFinanceiras[grupo.chavePlano] : null;
            let textoFinanceiro = mensagemComparacoesFinanceiras;
            if (comparacao) {
                let sinalImpacto = comparacao.diferenca > 0 ? '+' : (comparacao.diferenca < 0 ? '−' : '');
                textoFinanceiro =
                    'Custo do cenário selecionado: ' +
                    moedaReal(comparacao.custoAtual) + '/mês. ' +
                    'Custo com a alternativa: ' +
                    moedaReal(comparacao.custoNovo) + '/mês. ' +
                    'Impacto mensal: ' + sinalImpacto +
                    moedaReal(Math.abs(comparacao.diferenca)) + '. ';
                if (comparacao.orcamento <= 0) {
                    textoFinanceiro += 'Defina um orçamento para avaliar a viabilidade financeira.';
                } else if (comparacao.saldo >= 0) {
                    textoFinanceiro +=
                        'A alternativa permanece dentro do orçamento. ' +
                        'Saldo estimado: ' +
                        moedaReal(comparacao.saldo) + '.';
                } else {
                    textoFinanceiro +=
                        'A alternativa ultrapassa o orçamento em ' +
                        moedaReal(Math.abs(comparacao.saldo)) + '.';
                }
            }
            let noPlano = ESTADO.acoes.some(function (acao) { return acao.key === grupo.chavePlano; });
            html += `
            <article class="cartao decisao"
                     style="--status:var(--orange)">

                <span class="numero-decisao">
                    0${quantidadeDecisoes}
                </span>

                <div>

                    <div class="cabecalho-decisao">

                        <h3>${grupo.titulo}</h3>

                        <span class="etiqueta-decisao">
                            AVALIAR INVESTIMENTO
                        </span>

                    </div>

                    <span class="etiqueta-etapa">Evidência</span>
                    <p>
                        ${evidencias.join('<br>')}
                    </p>

                    <span class="etiqueta-etapa">Risco a validar</span>
                    <p>${grupo.risco}</p>

                    <span class="etiqueta-etapa">Alternativa para comparar</span>
                    <p>${grupo.alternativa}</p>

                    <div class="evidencia">
                        <strong>Impacto financeiro estimado:</strong>
                        <p>${escaparHtml(textoFinanceiro)}</p>
                    </div>

                    <span class="etiqueta-etapa">Decisão sugerida</span>
                    <div class="recomendacao">

                        <span>AVALIAR ›</span>

                        <span>${grupo.acao}</span>

                    </div>

                    <p>
                        <small>
                            O impacto financeiro é uma estimativa baseada
                            na configuração atual e nas tarifas utilizadas
                            pelo simulador. A expansão não garante que
                            os problemas operacionais sejam resolvidos.
                        </small>
                    </p>

                    <button
                        type="button"
                        class="acao-inline"
                        data-add="${grupo.chavePlano}"
                        ${noPlano ? 'disabled' : ''}
                    >
                        ${noPlano
                    ? '✓ No plano de ação'
                    : '+ Adicionar ao plano'}
                    </button>

                </div>

            </article>
        `;
        }
        if (quantidadeDecisoes === 0) {
            $('decisionSummary').textContent =
                'Nenhum alerta operacional identificado pelas métricas disponíveis neste período.';
            html = `
            <article class="cartao">
                <h3>Sem alertas operacionais neste período</h3>
                <p>
                    As métricas analisadas não apresentaram
                    ultrapassagens dos limites considerados.
                </p>
            </article>
        `;
        }
        lista.innerHTML = html;
        if (quantidadeDecisoes > 0) {
            $('decisionSummary').textContent =
                quantidadeDecisoes + ' frente(s) de investimento para avaliar com base nas evidências do período.';
        }
        atualizarEstadoRelatorio();
    }

    // PLANO DE AÇÃO

    function salvarPlano() {
        try {
            let chave = chavePlanoGerencial();
            if (!chave) {
                return;
            }
            localStorage.setItem(chave, JSON.stringify(ESTADO.acoes));
        } catch (erro) {
            console.error('Não foi possível salvar o plano:', erro);
        }
    }

    function carregarPlano() {
        try {
            let chave = chavePlanoGerencial();
            if (!chave) {
                ESTADO.acoes = [];
                return;
            }
            let texto = localStorage.getItem(chave);
            let dados = JSON.parse(texto || '[]');
            if (Array.isArray(dados)) {
                for (let i = 0; i < dados.length; i++) {
                    if (dados[i] && REGRAS[dados[i].key]) {
                        ESTADO.acoes.push({ key: dados[i].key });
                    }
                }
            }
        } catch (erro) {
            ESTADO.acoes = [];
        }
    }

    function atualizarPlano() {
        let quantidade = ESTADO.acoes.length;
        if (quantidade === 1) {
            $('planCount').textContent = '1 item';
        } else {
            $('planCount').textContent = quantidade + ' itens';
        }
        if (quantidade === 0) {
            $('planList').innerHTML = `
                <li class="plano-vazio">
                    Selecione “Adicionar ao plano”
                    em uma das recomendações.
                </li>
            `;
            return;
        }
        let html = '';
        for (let i = 0; i < ESTADO.acoes.length; i++) {
            let componente = ESTADO.acoes[i].key;
            let regra = REGRAS[componente];
            html += `
                <li class="item-plano">

                    <div class="cabecalho-item-plano">

                        <strong>
                            ${componente} · ${regra.titulo}
                        </strong>

                        <button
                            type="button"
                            data-remove="${componente}"
                            aria-label="Remover ${componente}"
                        >
                            ×
                        </button>

                    </div>

                    <p>${regra.acao}</p>

                </li>
            `;
        }
        $('planList').innerHTML = html;
    }

    // SIMULADOR FINANCEIRO

    function valorCampo(id) {
        let valor = Number($(id).value);
        if (!Number.isFinite(valor) || valor < 0) {
            return 0;
        }
        return valor;
    }

    // ORÇAMENTO E PREVISÃO FINANCEIRA

    function atualizarPlanejamento() {
        $('kpiBudget').textContent = '—';
        $('kpiBudget').closest('.cartao-indicador').classList.remove('alerta-orcamento');
        $('orcamentoSituacao').textContent = 'Atualizando análise financeira...';
        $('orcamentoSituacao').style.color = 'var(--muted)';
        $('orcamentoProgresso').value = 0;
        $('previsaoMensal').innerHTML = `
        <p class="descricao-orcamento">
            Atualizando previsão financeira...
        </p>
    `;
        ESTADO.custos.planejamento = { previsoes: [] };
    }

    function atualizarBilling() {
        let extra = valorCampo('extraNodes');
        let armazenamento = valorCampo('storage');
        let trafego = valorCampo('egress');
        ESTADO.custos = {
            extra: extra,
            storage: armazenamento,
            egress: trafego,
            api: null,
            planejamento: { previsoes: [] }
        };
        if (extra === 1) {
            $('extraNodesText').textContent = '+1 nó';
        } else {
            $('extraNodesText').textContent = '+' + extra + ' nós';
        }
        $('storageText').textContent = numeroFormatado(armazenamento) + ' GB';
        $('egressText').textContent = numeroFormatado(trafego) + ' TB/mês';
        $('billingUsd').textContent = 'Calculando valor em dólares...';
        $('billingBase').textContent = '—';
        $('billingDelta').textContent = '—';
        $('billingDeltaPct').textContent = 'Calculando variação...';
        $('billingEvaluation').textContent = 'Calculando impacto financeiro...';
        $('kpiCost').textContent = '—';
        $('kpiCostNote').textContent = 'Atualizando estimativa...';
        // Limpa as visualizações anteriores.
        $('billingStack').innerHTML = '';
        $('billingRows').textContent = 'Atualizando composição dos custos...';
        $('forecastBars').textContent = 'Calculando comparação de cenários...';
        atualizarPlanejamento();
        $('kpiMain').textContent = '—';
        $('kpiMainNote').textContent = 'Atualizando análise do orçamento...';
        atualizarResumoCenarioFinanceiro();
        agendarSimulacaoFinanceira();
    }

    function atualizarEstadoRelatorio() {
        let botao = $('buttonRelatorio');
        if (!botao) {
            return;
        }
        let dadosOperacionaisProntos =
            estadoOperacional === 'disponivel' && obterServidoresGold().length > 0;
        let dadosFinanceirosProntos =
            Boolean(ESTADO.custos && ESTADO.custos.api) &&
            !simulacaoFinanceiraAtualizando;
        botao.disabled = !(dadosOperacionaisProntos && dadosFinanceirosProntos);
    }

    // MENSAGENS E MODAIS

    function mostrarToast(mensagem) {
        $('toast').textContent = mensagem;
        $('toast').hidden = false;
        setTimeout(function () { $('toast').hidden = true; }, 3200);
    }

    function abrirModal(titulo, mensagem) {
        $('dialogTitle').textContent = titulo;
        $('dialogText').textContent = mensagem;
        $('overlay').hidden = false;
        $('closeDialog').focus();
    }

    // NAVEGAÇÃO POR ABAS
    const ABAS = { executivo: [ 'resumo', 'billing' ], decisoes: [ 'decisoes', 'relatorios' ] };

    function mostrarAba(nome, rolar) {
        if (!ABAS[nome]) {
            return;
        }
        let nomes = Object.keys(ABAS);
        for (let i = 0; i < nomes.length; i++) {
            let aba = nomes[i];
            for (let j = 0; j < ABAS[aba].length; j++) {
                let secao = $(ABAS[aba][j]);
                if (secao) {
                    secao.hidden = aba !== nome;
                }
            }
        }
        let botoes = document.querySelectorAll('.aba-gerencial');
        for (let i = 0; i < botoes.length; i++) {
            let ativo = botoes[i].dataset.tab === nome;
            botoes[i].classList.toggle('ativo', ativo);
            botoes[i].setAttribute('aria-pressed', String(ativo));
        }
        if (rolar) {
            document.querySelector('.navegacao-gerencial').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    function prepararNavegacao() {
        let menu = document.querySelector('.navegacao-gerencial');
        if (!menu) {
            return;
        }
        let primeiraAba = menu.querySelector('[data-tab]');
        if (!primeiraAba) {
            return;
        }
        menu.addEventListener('click', function (evento) {
            let botao = evento.target.closest('[data-tab]');
            if (botao) {
                mostrarAba(botao.dataset.tab, true);
            }
        });
        let atalhos = document.querySelectorAll('[data-aba-link]');
        for (let i = 0; i < atalhos.length; i++) {
            atalhos[i].addEventListener('click', function (evento) {
                evento.preventDefault();
                mostrarAba(atalhos[i].dataset.abaLink, true);
            });
        }
        let parametros = new URLSearchParams(window.location.search);
        let abaInicial = parametros.get('aba');
        if (!ABAS[abaInicial]) {
            abaInicial = 'executivo';
        }
        mostrarAba(abaInicial, false);
    }

    // ATUALIZAÇÃO GERAL DA DASHBOARD

    function atualizarDashboard() {
        // Inicia o painel sem dados operacionais fictícios.
        ESTADO.servidores = [];
        atualizarResumo();
        atualizarDecisoes();
        atualizarPlano();
        atualizarBilling();
    }

    function prepararDadosRelatorio() {
        let financeiro = ESTADO.custos?.api;
        if (simulacaoFinanceiraAtualizando || !financeiro) {
            throw new Error('Aguarde a conclusão da simulação financeira.');
        }
        if (estadoOperacional !== 'disponivel') {
            throw new Error('Aguarde a conclusão da consulta operacional do período selecionado.');
        }
        let servidores = obterServidoresGold();
        if (servidores.length === 0) {
            throw new Error('Não há dados operacionais disponíveis para o período.');
        }
        if (!Array.isArray(financeiro.previsoes) || financeiro.previsoes.length !== 3) {
            throw new Error('Aguarde a conclusão da projeção financeira.');
        }
        let servidoresAtencao = 0;
        for (let servidor of servidores) {
            if (['CPU', 'RAM', 'Disco'].some(function (componente) {
                return componenteComRisco(servidor, componente);
            })) {
                servidoresAtencao++;
            }
        }
        let previsoes = [];
        for (let previsao of financeiro.previsoes) {
            previsoes.push({ mes: 'Mês ' + previsao.mes, custo: previsao.custo });
        }
        let recomendacoes = [];
        let riscos = { CPU: false, RAM: false, Disco: false };
        for (let servidor of servidores) {
            for (let componente of Object.keys(riscos)) {
                if (componenteComRisco(servidor, componente)) {
                    riscos[componente] = true;
                }
            }
        }
        if (riscos.CPU) {
            recomendacoes.push(REGRAS.CPU.acao);
        }
        if (riscos.RAM) {
            recomendacoes.push(REGRAS.RAM.acao);
        }
        if (riscos.Disco) {
            recomendacoes.push(REGRAS.Disco.acao);
        }
        let insights = Array.isArray(financeiro.insights) ? financeiro.insights : [];
        for (let insight of insights) {
            recomendacoes.push(insight);
        }
        for (let acao of ESTADO.acoes) {
            if (REGRAS[acao.key]) {
                recomendacoes.push(REGRAS[acao.key].acao);
            }
        }
        if (recomendacoes.length === 0) {
            recomendacoes.push('Continuar acompanhando os indicadores operacionais e financeiros.');
        }
        let dados = {
            dataGeracao: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
            cenario: 'Histórico operacional - ' + periodoGestor +
                ' | Cenário financeiro simulado: ' + $('scenarioResumo').textContent,
            totalServidores: servidores.length,
            servidoresAtencao: servidoresAtencao,
            custoEstimado: financeiro.custoTotal,
            orcamentoMensal: financeiro.orcamentoTotal,
            previsoes: previsoes,
            recomendacoes: recomendacoes
        };
        return dados;
    }

    async function baixarRelatorio() {
        let botao = $('buttonRelatorio');
        if (botao.disabled) {
            mostrarToast('Aguarde os dados operacionais e financeiros do cenário selecionado.');
            return;
        }
        botao.disabled = true;
        botao.textContent = 'Gerando relatório...';
        try {
            let dados = prepararDadosRelatorio();
            let resposta = await fetch('/gestor/relatorio', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(dados)
            });
            if (!resposta.ok) {
                let erro = await resposta.json();
                throw new Error(erro.mensagem || 'Erro ao gerar relatório.');
            }
            let arquivo = await resposta.blob();
            let url = URL.createObjectURL(arquivo);
            let link = document.createElement('a');
            link.href = url;
            link.download = 'relatorio-gerencial.pdf';
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            mostrarToast('Relatório gerado com sucesso!');
        } catch (erro) {
            console.error(erro);
            mostrarToast(erro.message);
        } finally {
            botao.textContent = 'Gerar relatório executivo';
            atualizarEstadoRelatorio();
        }
    }

    function imprimirDashboard() {
        let folha = new URL('./css/painel_gestor_insight.css', window.location.href).href;
        let quadro = document.createElement('iframe');
        quadro.title = 'Impressão da dashboard StreamGuard';
        quadro.style.position = 'fixed';
        quadro.style.right = '0';
        quadro.style.bottom = '0';
        quadro.style.width = '1px';
        quadro.style.height = '1px';
        quadro.style.border = '0';
        quadro.style.opacity = '0';
        quadro.style.pointerEvents = 'none';
        quadro.onload = function () {
            let documento = quadro.contentDocument;
            documento.body.appendChild($('main-content').cloneNode(true));
            quadro.contentWindow.addEventListener('afterprint', function () {
                quadro.remove();
            }, { once: true });
            quadro.contentWindow.focus();
            quadro.contentWindow.print();
        };
        quadro.srcdoc =
            '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">' +
            '<meta name="viewport" content="width=device-width, initial-scale=1">' +
            '<title>Dashboard StreamGuard</title>' +
            '<link rel="stylesheet" href="' + escaparHtml(folha) + '">' +
            '</head><body></body></html>';
        document.body.appendChild(quadro);
    }

    // EVENTOS

    function configurarEventos() {
        $('filtroPeriodoGestor').addEventListener('click', function (evento) {
            let botao = evento.target.closest('[data-periodo]');
            if (!botao || !$('filtroPeriodoGestor').contains(botao)) {
                return;
            }
            let periodo = botao.dataset.periodo;
            if (periodo !== '24h' && periodo !== '7d' && periodo !== '30d') {
                return;
            }
            periodoGestor = periodo;
            let botoes = $('filtroPeriodoGestor').querySelectorAll('[data-periodo]');
            for (let i = 0; i < botoes.length; i++) {
                let ativo = botoes[i].dataset.periodo === periodoGestor;
                botoes[i].classList.toggle('ativo', ativo);
                botoes[i].setAttribute('aria-pressed', String(ativo));
            }
            carregarPeriodoGestor();
        });

        // PLANO DE AÇÃO

        $('decisionList').addEventListener('click', function (evento) {
            let botao = evento.target.closest('[data-add]');
            if (!botao) {
                return;
            }
            let existe = ESTADO.acoes.some(function (acao) { return acao.key === botao.dataset.add; });
            if (!existe) {
                ESTADO.acoes.push({ key: botao.dataset.add });
                salvarPlano();
                atualizarPlano();
                atualizarDecisoes();
                mostrarToast('Ação adicionada ao plano gerencial.');
            }
        });

        $('planList').addEventListener('click', function (evento) {
            let botao = evento.target.closest('[data-remove]');
            if (!botao) {
                return;
            }
            ESTADO.acoes = ESTADO.acoes.filter(function (acao) { return acao.key !== botao.dataset.remove; });
            salvarPlano();
            atualizarPlano();
            atualizarDecisoes();
        });

        let campos = [
            'extraNodes',
            'storage',
            'egress',
            'priceNode',
            'hours',
            'priceStorage',
            'priceTraffic',
            'fx'
        ];

        for (let i = 0; i < campos.length; i++) {
            $(campos[i]).addEventListener('input', atualizarBilling);
        }

        // EVENTOS DO PLANEJAMENTO FINANCEIRO

        let camposPlanejamento = [
            'orcamentoMensal',
            'crescimentoMensal',
            'pctCpu',
            'pctRam',
            'pctDisco',
            'pctRede',
            'rateioCpu'
        ];

        for (let i = 0; i < camposPlanejamento.length; i++) {
            $(camposPlanejamento[i]).addEventListener('input', function () {
                salvarOrcamentoLocal();
                atualizarBilling();
            });
        }

        // IMPRESSÃO DA DASHBOARD

        $('buttonRelatorio').addEventListener('click', baixarRelatorio);

        $('buttonPrint').addEventListener('click', function () {
            mostrarToast('Na janela de impressão, escolha "Salvar como PDF".');
            setTimeout(imprimirDashboard, 200);
        });

        // EXPLICAÇÃO DOS INDICADORES

        $('buttonMethod').addEventListener('click', function () {
            let mensagem =
                'Os indicadores operacionais consideram o histórico da infraestrutura no período selecionado.\n\n' +
                'As médias representam a utilização dos recursos durante o período selecionado.\n\n' +
                'Os picos indicam os maiores valores registrados nas janelas analisadas.\n\n' +
                'As janelas com limites ultrapassados não representam necessariamente incidentes individuais.\n\n' +
                'O custo mensal representa uma projeção baseada nas tarifas públicas da AWS e na capacidade configurada, não o faturamento da conta.\n\n' +
                'As alternativas de investimento são simulações. Uma expansão não garante a resolução dos problemas identificados.';
            abrirModal('Como interpretar os indicadores', mensagem);
        });

        // FECHAMENTO DOS MODAIS

        $('closeDialog').addEventListener('click', function () { $('overlay').hidden = true; });

        $('overlay').addEventListener('click', function (evento) {
            if (evento.target === $('overlay')) {
                $('overlay').hidden = true;
            }
        });

        document.addEventListener('keydown', function (evento) {
            if (evento.key === 'Escape') {
                $('overlay').hidden = true;
            }
        });
    }

    function carregarPlanejamento() {
        try {
            let chave = chaveOrcamentoGerencial();
            if (!chave) {
                return;
            }
            let texto = localStorage.getItem(chave);

            if (!texto) {
                return;
            }

            let configuracao = JSON.parse(texto);
            let distribuicao = configuracao.distribuicaoOrcamento || {};

            let campos = [
                ['orcamentoMensal', configuracao.orcamentoMensal],
                ['crescimentoMensal', configuracao.crescimentoMensal],
                ['rateioCpu', configuracao.rateioCpu],
                ['pctCpu', distribuicao.CPU],
                ['pctRam', distribuicao.RAM],
                ['pctDisco', distribuicao.Disco],
                ['pctRede', distribuicao.Rede]
            ];

            for (let i = 0; i < campos.length; i++) {
                let id = campos[i][0];
                let valor = campos[i][1];

                if (valor === undefined || valor === null || valor === '') {
                    continue;
                }

                let numero = Number(valor);

                if (Number.isFinite(numero) && numero >= 0 && (id === 'orcamentoMensal' || numero <= 100)) {
                    $(id).value = numero;
                }
            }
        } catch (erro) {
            console.error('Não foi possível recuperar o planejamento:', erro);
        }
    }

    // CONSULTA DE HISTÓRICO GOLD POR PERÍODO

    // Empresa escolhida no painel administrativo pelo perfil root.
    function empresaSelecionadaRoot() {
        try {
            let salvo = JSON.parse(localStorage.getItem('streamguard:empresa-selecionada'));
            let id = salvo && typeof salvo === 'object' ? Number(salvo.id) : Number(salvo);

            return Number.isSafeInteger(id) && id > 0 ? id : null;
        } catch (erro) {
            return null;
        }
    }

    let periodoGestor = '24h';
    let requisicaoPeriodo = 0;

    function marcarHistoricoIndisponivel(mensagem) {
        estadoOperacional = 'indisponivel';
        $('statusPeriodoGestor').textContent = mensagem;
        atualizarIndicadoresOperacionais();
    }

    function atualizarIndicadoresOperacionais() {
        atualizarResumo();
        atualizarDecisoes();
        atualizarEstadoRelatorio();
    }

    async function carregarPeriodoGestor() {
        let requisicao = ++requisicaoPeriodo;

        estadoOperacional = 'carregando';
        ESTADO.servidores = [];
        $('statusPeriodoGestor').textContent = 'Consultando histórico operacional de ' + periodoGestor + '...';
        atualizarIndicadoresOperacionais();

        try {
            let parametros =
                'periodo=' + encodeURIComponent(periodoGestor) +
                '&idUsuario=' + encodeURIComponent(sessionStorage.getItem('ID_USUARIO') || '');

            // root escolhe a empresa no painel administrativo; os demais perfis
            // têm a empresa descoberta pelo usuário no backend.
            if (window.SG && SG.perfil === 'root') {
                let empresaId = empresaSelecionadaRoot();

                if (empresaId) {
                    parametros += '&empresaId=' + encodeURIComponent(empresaId);
                }
            }

            let resposta = await fetch('/gestor/resumo?' + parametros, { cache: 'no-store' });

            let dados = {};

            try {
                dados = await resposta.json();
            } catch (erro) {
                // A resposta pode ser HTML caso a rota não esteja registrada.
            }

            if (requisicao !== requisicaoPeriodo) {
                return;
            }

            if (resposta.status === 400) {
                marcarHistoricoIndisponivel(
                    dados.mensagem || 'Selecione uma empresa para consultar a dashboard.'
                );
                return;
            }

            if (resposta.status === 401 || resposta.status === 403) {
                marcarHistoricoIndisponivel(
                    'Não foi possível acessar o histórico operacional. Verifique sua sessão de acesso.'
                );
                return;
            }

            if (resposta.status === 404) {
                marcarHistoricoIndisponivel('Histórico operacional temporariamente indisponível.');
                return;
            }

            if (!resposta.ok) {
                throw new Error(dados.mensagem || dados.erro || 'Falha ao consultar o histórico.');
            }

            let total = Number(dados.totalRegistros);

            if (!Number.isFinite(total)) {
                throw new Error('Não foi possível validar o histórico operacional.');
            }

            let servidoresGold = prepararServidoresGold(dados.metricas || []);

            if (servidoresGold.length > 0) {
                ESTADO.servidores = servidoresGold;
                estadoOperacional = 'disponivel';
            } else {
                ESTADO.servidores = [];
                estadoOperacional = 'sem-dados';
            }

            $('statusPeriodoGestor').textContent =
                servidoresGold.length === 0
                    ? 'Não há métricas completas disponíveis em ' + periodoGestor + '.'
                    : total + ' registros analisados em ' + periodoGestor +
                    '. Exibindo médias históricas de ' +
                    servidoresGold.length + ' servidores monitorados.';
            atualizarIndicadoresOperacionais();

        } catch (erro) {

            if (requisicao !== requisicaoPeriodo) {
                return;
            }

            marcarHistoricoIndisponivel('Histórico indisponível: ' + erro.message);
        }
    }

    // INICIALIZAÇÃO

    carregarPlano();
    carregarPlanejamento();
    atualizarDashboard();
    configurarEventos();
    carregarPrecosAws();
    carregarPeriodoGestor();
    prepararNavegacao();

})();
