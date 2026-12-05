var projeto = process.env.JIRA_ALERTA_PROJECT_KEY || "SUP";

// Prazo (em minutos) para resolver um chamado, por gravidade.
// Defina o de vocês no .env (JIRA_SLA_CRITICO_MIN e JIRA_SLA_ALERTA_MIN).
var SLA_MINUTOS = {
    critico: Number(process.env.JIRA_SLA_CRITICO_MIN) || 30,
    alerta: Number(process.env.JIRA_SLA_ALERTA_MIN) || 60
};

var MINUTO = 60 * 1000;
var HORA = 60 * MINUTO;

// Cada período do dashboard é dividido em "baldes" (as barras do gráfico)
var PERIODOS = {
    "24h": { baldes: 12, tamanho: 2 * HORA },
    "7d": { baldes: 7, tamanho: 24 * HORA },
    "30d": { baldes: 30, tamanho: 24 * HORA }
};

var CAMPOS = [
    "summary",
    "description",
    "status",
    "created",
    "updated",
    "resolutiondate",
    "priority",
    "assignee",
    "reporter",
    "issuetype",
    "labels"
];

function obterBaseUrl() {
    var dominio = process.env.JIRA_DOMAIN;

    if (!dominio) {
        throw new Error("JIRA_DOMAIN não está configurado no .env.");
    }

    dominio = dominio.replace(/^https?:\/\//, "").replace(/\/$/, "");

    if (!dominio.includes(".atlassian.net")) {
        dominio += ".atlassian.net";
    }

    return "https://" + dominio;
}

function obterCabecalhos() {
    if (!process.env.JIRA_EMAIL || !process.env.JIRA_API_TOKEN) {
        throw new Error("JIRA_EMAIL ou JIRA_API_TOKEN não está configurado no .env.");
    }

    var token = Buffer.from(
        process.env.JIRA_EMAIL + ":" + process.env.JIRA_API_TOKEN
    ).toString("base64");

    return {
        Authorization: "Basic " + token,
        Accept: "application/json",
        "Content-Type": "application/json"
    };
}

async function requisicaoJira(caminho, metodo, corpo) {
    var opcoes = {
        method: metodo || "GET",
        headers: obterCabecalhos()
    };

    if (corpo) {
        opcoes.body = JSON.stringify(corpo);
    }

    var resposta = await fetch(obterBaseUrl() + caminho, opcoes);
    var texto = await resposta.text();
    var dados = {};

    if (texto) {
        try {
            dados = JSON.parse(texto);
        } catch (erro) {
            dados = { mensagem: texto };
        }
    }

    if (!resposta.ok) {
        var mensagem = dados.errorMessages
            ? dados.errorMessages.join(", ")
            : dados.message || dados.mensagem || "Erro na comunicação com o Jira.";

        var erroJira = new Error(mensagem);
        erroJira.status = resposta.status;
        throw erroJira;
    }

    return dados;
}

function converterDescricao(conteudo) {
    if (!conteudo) return "";

    if (typeof conteudo === "string") return conteudo;

    if (Array.isArray(conteudo)) {
        return conteudo.map(converterDescricao).filter(Boolean).join("\n");
    }

    var texto = conteudo.text || "";
    var filhos = conteudo.content
        ? converterDescricao(conteudo.content)
        : "";

    return [texto, filhos].filter(Boolean).join("");
}

// ---------------------------------------------------------------
// Leitura dos dados de cada chamado
// ---------------------------------------------------------------

// Gravidade (não depende de o chamado já estar resolvido).
// Prioridade Highest = Crítico; o resto = Atenção.
function calcularSeveridade(issue) {
    var prioridade = issue.fields.priority
        ? issue.fields.priority.name.toLowerCase()
        : "";

    var titulo = (issue.fields.summary || "").toUpperCase();

    if (
        prioridade.includes("highest") ||
        prioridade.includes("blocker") ||
        prioridade.includes("critical") ||
        prioridade.includes("crítica") ||
        prioridade.includes("critica") ||
        titulo.startsWith("[CRÍTICO]") ||
        titulo.startsWith("[CRITICO]")
    ) {
        return "critico";
    }

    return "alerta";
}

function classificarStatus(issue) {
    var categoria = issue.fields.status &&
        issue.fields.status.statusCategory
        ? issue.fields.status.statusCategory.key
        : "";

    if (categoria === "done") {
        return "resolvido";
    }

    return calcularSeveridade(issue);
}

function identificarComponente(texto) {
    var t = texto.toLowerCase();

    if (t.includes("cpu")) return "CPU";
    if (t.includes("ram") || t.includes("memória") || t.includes("memoria")) return "RAM";
    if (t.includes("disco") || t.includes("armazenamento")) return "Disco";
    if (t.includes("rede")) return "Rede";

    return "Outros";
}

// "srv-servidor1" -> "Servidor 1" | "emp-atlas-media" -> "Atlas Media"
function nomeDoRotulo(rotulo, prefixo) {
    return rotulo.slice(prefixo.length)
        .replace(/-/g, " ")
        .replace(/([a-zA-Z])(\d)/g, "$1 $2")
        .replace(/\b\w/g, function (letra) { return letra.toUpperCase(); });
}

// "Servidor 1" -> "servidor1"
function slug(texto) {
    return texto
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

function acharRotulo(rotulos, prefixo) {
    return rotulos.find(function (rotulo) {
        return rotulo.startsWith(prefixo);
    }) || null;
}

// Normaliza nomes para comparar empresa sem depender de acentos, maiúsculas ou pontuação.
function normalizarNome(texto) {
    return String(texto || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

// Lê a empresa da descrição. Os chamados atuais usam dois formatos:
// "Empresa: 1 Servidor: 5 ..." e "Empresa: Tech Stream Ltda. Servidor: ...".
function extrairEmpresaDaDescricao(descricao) {
    var linha = /empresa\s*:\s*([^\n\r]+)/i.exec(descricao || "");

    if (!linha) {
        return { id: null, nome: null };
    }

    var trecho = linha[1].split(
        /\s+(?:servidor|componente|m[eé]trica|valor|limite|hor[aá]rio|ocorr[eê]ncia)\s*:/i
    )[0];

    var valor = trecho.trim().replace(/[.;,]+$/, "").trim();

    if (!valor) {
        return { id: null, nome: null };
    }

    if (/^\d+$/.test(valor)) {
        return { id: Number(valor), nome: null };
    }

    return { id: null, nome: valor };
}

// Confere se o chamado pertence à empresa consultada.
// Aceita label emp-* (novos chamados) e o campo "Empresa:" da descrição (chamados antigos).
function empresaDoAlerta(alerta, filtros) {
    if (!filtros.empresa && !filtros.empresaId && !filtros.empresaNome) {
        return true;
    }

    var alvoRotulo = filtros.empresa || "";
    var alvoId = Number(filtros.empresaId);
    var alvoNome = normalizarNome(
        filtros.empresaNome ||
        (filtros.empresa ? nomeDoRotulo(filtros.empresa, "emp-") : "")
    );

    if (alvoRotulo && alerta.empresaRotulo === alvoRotulo) {
        return true;
    }

    if (Number.isSafeInteger(alvoId) && alvoId > 0 && Number(alerta.empresaId) === alvoId) {
        return true;
    }

    if (alvoNome && normalizarNome(alerta.empresaNome) === alvoNome) {
        return true;
    }

    return false;
}

// Plano B quando o chamado ainda não tem labels.
// Exemplo de título: "[ATENÇÃO] Servidor 1 - CPU em 83,74%"
// Formato atual do ETL: "[CRÍTICO] StreamGuard servidor 13 USO_CPU: 95 %"
function extrairDadosDoTitulo(titulo) {
    var partes = /^\[[^\]]+\]\s*(.+?)\s+[-–—]\s+(.+?)\s+em\s+([\d.,]+)/i.exec(titulo || "");

    if (partes) {
        return {
            servidor: partes[1].trim(),
            componente: identificarComponente(partes[2]),
            medido: converterNumero(partes[3])
        };
    }

    var atual = /streamguard\s+servidor\s+(\S+)\s+(\S+?)\s*:\s*([\d.,]+)/i.exec(titulo || "");

    if (atual) {
        var nome = /^\d+$/.test(atual[1]) ? "Servidor " + atual[1] : atual[1];

        return {
            servidor: nome,
            componente: identificarComponente(atual[2]),
            medido: converterNumero(atual[3])
        };
    }

    return { servidor: null, componente: null, medido: null };
}

// Lê servidor e componente da descrição. Formatos atuais:
// "Servidor: 13 (srv-nexoplay-02)" e "Componente: CPU".
// Formato antigo: "Servidor: anderson (ID 2). Métrica: USO_DISCO..."
function extrairDadosDaDescricao(descricao) {
    var texto = descricao || "";
    var linhaServidor = /servidor\s*:\s*([^\n\r]+)/i.exec(texto);
    var linhaComponente = /componente\s*:\s*([^\n\r]+)/i.exec(texto);
    var linhaMetrica = /m[eé]trica\s*:\s*([^\n\r]+)/i.exec(texto);

    var servidor = null;

    if (linhaServidor) {
        var valor = linhaServidor[1].trim();
        var parenteses = /\(([^)]+)\)/.exec(valor);
        var base = valor.split("(")[0].replace(/[.;,]+$/, "").trim();
        var entreParenteses = parenteses ? parenteses[1].trim() : "";

        if (entreParenteses && !/^id\b/i.test(entreParenteses)) {
            servidor = entreParenteses;
        } else if (base) {
            servidor = /^\d+$/.test(base) ? "Servidor " + base : base;
        }
    }

    var componente = null;

    if (linhaComponente) {
        componente = identificarComponente(linhaComponente[1]);
    } else if (linhaMetrica) {
        componente = identificarComponente(linhaMetrica[1]);
    }

    return {
        servidor: servidor,
        componente: componente === "Outros" ? null : componente
    };
}

function converterNumero(texto) {
    var numero = parseFloat(String(texto).replace(",", "."));

    return isNaN(numero) ? null : numero;
}

// Lê o valor medido e o limite gravados na descrição. Aceita tanto o formato
// "medido=98.2 limite=85" quanto "Valor: 95" e "Limite MAXIMO: 90".
function extrairMedidoELimite(descricao) {
    var texto = descricao || "";
    var medido = /medido\s*=\s*([\d.,]+)/i.exec(texto) ||
        /valor\s*[:=]\s*([\d.,]+)/i.exec(texto);
    var limite = /limite[^:\n=]*\s*[:=]\s*([\d.,]+)/i.exec(texto);

    return {
        medido: medido ? converterNumero(medido[1]) : null,
        limite: limite ? converterNumero(limite[1]) : null
    };
}

function formatarAlerta(issue) {
    var campos = issue.fields || {};
    var status = campos.status || {};
    var prioridade = campos.priority || {};
    var tipo = campos.issuetype || {};
    var rotulos = campos.labels || [];

    var descricao = converterDescricao(campos.description);
    var doTitulo = extrairDadosDoTitulo(campos.summary);
    var daDescricao = extrairDadosDaDescricao(descricao);
    var medidos = extrairMedidoELimite(descricao);
    var empresaDaDescricao = extrairEmpresaDaDescricao(descricao);

    var rotuloServidor = acharRotulo(rotulos, "srv-");
    var rotuloEmpresa = acharRotulo(rotulos, "emp-");
    var rotuloComponente = acharRotulo(rotulos, "comp-");

    var servidor = rotuloServidor
        ? nomeDoRotulo(rotuloServidor, "srv-")
        : (daDescricao.servidor || doTitulo.servidor);

    return {
        id: issue.id,
        chave: issue.key,
        titulo: campos.summary || "Sem título",
        descricao: descricao,
        status: classificarStatus(issue),
        severidade: calcularSeveridade(issue),
        statusJira: status.name || "Não informado",
        categoriaStatus: status.statusCategory
            ? status.statusCategory.key
            : "",
        prioridade: prioridade.name || "Não definida",
        tipo: tipo.name || "Não definido",
        responsavel: campos.assignee
            ? campos.assignee.displayName
            : "Não atribuído",
        relator: campos.reporter
            ? campos.reporter.displayName
            : "Não informado",
        etiquetas: rotulos,
        servidor: servidor,
        servidorChave: rotuloServidor || (servidor ? "srv-" + slug(servidor) : null),
        empresa: rotuloEmpresa
            ? nomeDoRotulo(rotuloEmpresa, "emp-")
            : (empresaDaDescricao.nome || (empresaDaDescricao.id ? "Empresa " + empresaDaDescricao.id : null)),
        empresaRotulo: rotuloEmpresa,
        empresaNome: rotuloEmpresa ? nomeDoRotulo(rotuloEmpresa, "emp-") : empresaDaDescricao.nome,
        empresaId: empresaDaDescricao.id,
        componente: rotuloComponente
            ? identificarComponente(rotuloComponente)
            : (daDescricao.componente || doTitulo.componente),
        medido: medidos.medido !== null ? medidos.medido : doTitulo.medido,
        limite: medidos.limite,
        hora: campos.created || null,
        atualizado: campos.updated || null,
        resolvidoEm: campos.resolutiondate || null,
        url: obterBaseUrl() + "/browse/" + issue.key
    };
}


// O Jira devolve até 100 por vez; se houver mais, manda um nextPageToken
async function buscarIssues(jql, maxPaginas) {
    var issues = [];
    var token = null;
    var paginas = 0;

    do {
        var corpo = { jql: jql, maxResults: 100, fields: CAMPOS };

        if (token) {
            corpo.nextPageToken = token;
        }

        var resultado = await requisicaoJira("/rest/api/3/search/jql", "POST", corpo);

        issues = issues.concat(resultado.issues || []);
        token = resultado.nextPageToken || null;
        paginas++;

    } while (token && paginas < maxPaginas);

    issues.truncado = Boolean(token);

    return issues;
}

async function listarAlertas() {
    var jql = 'project = "' + projeto + '" ORDER BY created DESC';

    var issues = await buscarIssues(jql, 1);

    return issues.map(formatarAlerta);
}

async function buscarAlerta(chave) {
    var issue = await requisicaoJira(
        "/rest/api/3/issue/" + encodeURIComponent(chave) +
        "?fields=" + CAMPOS.join(","),
        "GET"
    );

    return formatarAlerta(issue);
}

async function buscarUltimasColetas() {
    return {};
}

function periodoValido(chave) {
    return Object.prototype.hasOwnProperty.call(PERIODOS, chave);
}

function minutosEntre(inicioIso, fimIso) {
    return (new Date(fimIso).getTime() - new Date(inicioIso).getTime()) / MINUTO;
}

function mediaMinutos(alertas) {
    if (alertas.length === 0) return null;

    var soma = alertas.reduce(function (total, alerta) {
        return total + minutosEntre(alerta.hora, alerta.resolvidoEm);
    }, 0);

    return Math.round(soma / alertas.length);
}

function ordenarPorNome(a, b) {
    return a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });
}

function ordenarContagem(objeto) {
    return Object.keys(objeto)
        .map(function (nome) { return { nome: nome, total: objeto[nome] }; })
        .sort(function (a, b) { return b.total - a.total; });
}

async function obterDashboard(chavePeriodo, filtros) {
    filtros = filtros || {};

    var periodo = PERIODOS[chavePeriodo] || PERIODOS["24h"];
    var duracao = periodo.baldes * periodo.tamanho;
    var agora = Date.now();

    var inicioDoDia = new Date();
    inicioDoDia.setHours(0, 0, 0, 0);
    inicioDoDia = inicioDoDia.getTime();

    // 24h: janela móvel (agora - 24h).
    // 7d e 30d: cada barra é um dia do calendário e a última barra é HOJE
    // (antes as barras começavam no meio do dia e a data de hoje nunca aparecia).
    var porDia = periodo.tamanho >= 24 * HORA;
    var inicio = porDia
        ? inicioDoDia - (periodo.baldes - 1) * periodo.tamanho
        : agora - duracao;
    var inicioAnterior = inicio - duracao;

    // Quantas horas para trás o Jira precisa buscar (período atual + anterior)
    var horasBusca = Math.ceil((agora - inicioAnterior) / HORA) + 1;

    // Base da consulta: apenas o projeto. A empresa é filtrada em JS para aceitar
    // chamados antigos sem label emp-* e chamados novos com esse label.
    var base = 'project = "' + projeto + '"';

    // 3 consultas: criados (período atual + anterior), abertos agora e resolvidos
    var resultados = await Promise.all([
        buscarIssues(base + " AND created >= -" + horasBusca + "h ORDER BY created DESC", 30),
        buscarIssues(base + " AND statusCategory != Done ORDER BY created DESC", 10),
        buscarIssues(base + " AND resolved >= -" + horasBusca + "h ORDER BY resolved DESC", 30)
    ]);

    function doEmpresa(alerta) {
        return empresaDoAlerta(alerta, filtros);
    }

    var criadosTodos = resultados[0].map(formatarAlerta).filter(doEmpresa);
    var abertosTodos = resultados[1].map(formatarAlerta).filter(doEmpresa);
    var resolvidosTodos = resultados[2].map(formatarAlerta).filter(doEmpresa);

    // Lista do seletor de servidor (antes de filtrar)
    var vistos = {};

    criadosTodos.concat(abertosTodos).forEach(function (alerta) {
        if (alerta.servidorChave) {
            vistos[alerta.servidorChave] = alerta.servidor;
        }
    });

    var servidoresDisponiveis = Object.keys(vistos)
        .map(function (chave) { return { chave: chave, nome: vistos[chave] }; })
        .sort(ordenarPorNome);

    // O Jira não filtra por servidor com a nossa lógica de fallback, então filtramos aqui
    function doServidor(alerta) {
        return !filtros.servidor || alerta.servidorChave === filtros.servidor;
    }

    var criados = criadosTodos.filter(doServidor);
    var abertos = abertosTodos.filter(doServidor);
    var resolvidos = resolvidosTodos.filter(doServidor);

    // --- Período atual x anterior ---
    var doPeriodo = [];
    var criadosAnterior = 0;

    criados.forEach(function (alerta) {
        var momento = new Date(alerta.hora).getTime();

        if (momento >= inicio) {
            doPeriodo.push(alerta);
        } else if (momento >= inicioAnterior) {
            criadosAnterior++;
        }
    });

    var resolvidosCriados = doPeriodo.filter(function (alerta) {
        return alerta.categoriaStatus === "done";
    }).length;

    // --- Alertas em aberto e variação desde o começo do dia ---
    var abertosNoInicioDoDia =
        abertos.filter(function (alerta) {
            return new Date(alerta.hora).getTime() < inicioDoDia;
        }).length +
        resolvidos.filter(function (alerta) {
            return new Date(alerta.hora).getTime() < inicioDoDia &&
                alerta.resolvidoEm &&
                new Date(alerta.resolvidoEm).getTime() >= inicioDoDia;
        }).length;

    // --- Tempo para resolver e prazo (SLA) ---
    var resolvidosAtual = resolvidos.filter(function (alerta) {
        return alerta.resolvidoEm && new Date(alerta.resolvidoEm).getTime() >= inicio;
    });

    var resolvidosAnterior = resolvidos.filter(function (alerta) {
        var momento = alerta.resolvidoEm ? new Date(alerta.resolvidoEm).getTime() : 0;

        return momento >= inicioAnterior && momento < inicio;
    });

    var dentroDoSla = null;

    if (resolvidosAtual.length > 0) {
        var noPrazo = resolvidosAtual.filter(function (alerta) {
            return minutosEntre(alerta.hora, alerta.resolvidoEm) <= SLA_MINUTOS[alerta.severidade];
        }).length;

        dentroDoSla = Math.round(noPrazo / resolvidosAtual.length * 100);
    }

    // --- Etapas dos chamados e o mais antigo ainda aberto ---
    var etapas = {
        abertos: abertos.filter(function (a) { return a.categoriaStatus !== "indeterminate"; }).length,
        emAndamento: abertos.filter(function (a) { return a.categoriaStatus === "indeterminate"; }).length,
        resolvidos: resolvidosAtual.length
    };

    var maisAntigo = null;

    if (abertos.length > 0) {
        var antigo = abertos[abertos.length - 1]; // lista vem do mais novo pro mais antigo

        maisAntigo = {
            chave: antigo.chave,
            minutos: Math.round((agora - new Date(antigo.hora).getTime()) / MINUTO)
        };
    }

    // --- Recorrentes: mesmo servidor + componente de novo em menos de 24h ---
    var recorrentes = 0;
    var ultimaVez = {};

    doPeriodo.slice().reverse().forEach(function (alerta) {
        if (!alerta.servidorChave || !alerta.componente) return;

        var chave = alerta.servidorChave + "|" + alerta.componente;
        var momento = new Date(alerta.hora).getTime();

        if (ultimaVez[chave] !== undefined && momento - ultimaVez[chave] <= 24 * HORA) {
            recorrentes++;
        }

        ultimaVez[chave] = momento;
    });

    // --- Barras do gráfico ---
    function posicaoNoBalde(alerta) {
        var posicao = Math.floor((new Date(alerta.hora).getTime() - inicio) / periodo.tamanho);

        return Math.min(Math.max(posicao, 0), periodo.baldes - 1);
    }

    var baldes = [];

    for (var i = 0; i < periodo.baldes; i++) {
        baldes.push({
            inicio: new Date(inicio + i * periodo.tamanho).toISOString(),
            alerta: 0,
            critico: 0
        });
    }

    doPeriodo.forEach(function (alerta) {
        baldes[posicaoNoBalde(alerta)][alerta.severidade]++;
    });

    // --- Servidores ---
    var porServidor = {};

    doPeriodo.forEach(function (alerta) {
        var chave = alerta.servidorChave || "srv-nao-identificado";

        if (!porServidor[chave]) {
            porServidor[chave] = {
                chave: chave,
                nome: alerta.servidor || "Não identificado",
                empresa: alerta.empresa,
                total: 0,
                criticos: 0,
                abertos: 0,
                componentes: {},
                ultimoAlerta: alerta.hora // o primeiro que aparece é o mais recente
            };
        }

        var servidor = porServidor[chave];
        var componente = alerta.componente || "Outros";

        servidor.total++;
        servidor.componentes[componente] = (servidor.componentes[componente] || 0) + 1;

        if (alerta.severidade === "critico") {
            servidor.criticos++;
        }
    });

    abertos.forEach(function (alerta) {
        var chave = alerta.servidorChave || "srv-nao-identificado";

        if (porServidor[chave]) {
            porServidor[chave].abertos++;
        }
    });

    var coletas = await buscarUltimasColetas();

    var servidores = Object.keys(porServidor)
        .map(function (chave) { return porServidor[chave]; })
        .sort(function (a, b) { return b.total - a.total; })
        .slice(0, 5)
        .map(function (servidor) {
            return {
                chave: servidor.chave,
                nome: servidor.nome,
                empresa: servidor.empresa,
                total: servidor.total,
                criticos: servidor.criticos,
                abertos: servidor.abertos,
                componentes: ordenarContagem(servidor.componentes),
                ultimoAlerta: servidor.ultimoAlerta,
                ultimaColeta: coletas[servidor.chave] || null
            };
        });

    // --- Insight: servidor que mais concentra alertas ---
    var insight = null;

    if (servidores.length > 0 && doPeriodo.length > 0) {
        var topo = servidores[0];
        var somaTopo = topo.componentes[0].total;
        var nomesComponentes = [topo.componentes[0].nome];
        var quaseTodos = false;

        if (somaTopo / topo.total >= 0.8) {
            quaseTodos = true;
        } else if (topo.componentes.length > 1 &&
            (somaTopo + topo.componentes[1].total) / topo.total >= 0.8) {
            quaseTodos = true;
            nomesComponentes.push(topo.componentes[1].nome);
        }

        var janela = null;

        if (chavePeriodo === "24h") {
            var contagem = baldes.map(function () { return 0; });

            doPeriodo.forEach(function (alerta) {
                if ((alerta.servidorChave || "srv-nao-identificado") === topo.chave) {
                    contagem[posicaoNoBalde(alerta)]++;
                }
            });

            var melhor = 0;
            var melhorSoma = -1;

            for (var j = 0; j < contagem.length - 1; j++) {
                if (contagem[j] + contagem[j + 1] > melhorSoma) {
                    melhorSoma = contagem[j] + contagem[j + 1];
                    melhor = j;
                }
            }

            if (melhorSoma / topo.total >= 0.5) {
                janela = [melhor, melhor + 1];
            }
        }

        insight = {
            servidor: topo.nome,
            total: topo.total,
            totalGeral: doPeriodo.length,
            percentual: Math.round(topo.total / doPeriodo.length * 100),
            componentes: nomesComponentes,
            quaseTodos: quaseTodos,
            janela: janela
        };
    }

    // --- Histórico: TODOS os alertas do período, com os resolvidos no final ---
    // (dentro de cada grupo continua do mais novo para o mais antigo)
    var historico = doPeriodo.filter(function (alerta) {
        return alerta.categoriaStatus !== "done";
    }).concat(doPeriodo.filter(function (alerta) {
        return alerta.categoriaStatus === "done";
    }));

    var empresaDoJira = filtros.empresaNome || null;

    if (!empresaDoJira) {
        criadosTodos.concat(abertosTodos, resolvidosTodos).some(function (alerta) {
            if (alerta.empresa) {
                empresaDoJira = alerta.empresa;
                return true;
            }
            return false;
        });
    }

    if (!empresaDoJira && filtros.empresa) {
        empresaDoJira = nomeDoRotulo(filtros.empresa, "emp-");
    }

    return {
        periodo: chavePeriodo,
        projeto: projeto,
        empresa: empresaDoJira,
        truncado: Boolean(resultados[0].truncado),
        abertos: abertos.length,
        variacaoAbertos: abertos.length - abertosNoInicioDoDia,
        criticosAbertos: abertos.filter(function (a) { return a.severidade === "critico"; }).length,
        criados: doPeriodo.length,
        criadosAnterior: criadosAnterior,
        resolvidosCriados: resolvidosCriados,
        taxaResolucao: doPeriodo.length > 0
            ? Math.round(resolvidosCriados / doPeriodo.length * 100)
            : null,
        tempoMedioMinutos: mediaMinutos(resolvidosAtual),
        tempoMedioAnteriorMinutos: mediaMinutos(resolvidosAnterior),
        recorrentes: recorrentes,
        baldes: baldes,
        etapas: etapas,
        dentroDoSla: dentroDoSla,
        maisAntigo: maisAntigo,
        insight: insight,
        servidores: servidores,
        servidoresDisponiveis: servidoresDisponiveis,
        historico: historico,
        notificacoes: abertos.slice(0, 20).map(function (alerta) {
            return { chave: alerta.chave, titulo: alerta.titulo, status: alerta.severidade };
        })
    };
}

async function reconhecerAlerta(chave) {
    var resultado = await requisicaoJira(
        "/rest/api/3/issue/" + encodeURIComponent(chave) + "/transitions",
        "GET"
    );

    var transicoes = resultado.transitions || [];

    // Reconhecer significa concluir o chamado no fluxo do Jira.
    var transicao = transicoes.find(function (item) {
        return item.to &&
            item.to.statusCategory &&
            item.to.statusCategory.key === "done";
    });

    if (!transicao) {
        throw new Error(
            "O Jira não disponibilizou uma transição para concluir este chamado. Verifique o workflow e as permissões do usuário da integração."
        );
    }

    await requisicaoJira(
        "/rest/api/3/issue/" + encodeURIComponent(chave) + "/transitions",
        "POST",
        {
            transition: {
                id: transicao.id
            }
        }
    );

    return true;
}

module.exports = {
    listarAlertas: listarAlertas,
    buscarAlerta: buscarAlerta,
    obterDashboard: obterDashboard,
    periodoValido: periodoValido,
    reconhecerAlerta: reconhecerAlerta
};