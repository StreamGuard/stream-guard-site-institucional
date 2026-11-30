var fs = require("fs");
var path = require("path");
var database = require("../database/config");

function transformarCsv(texto) {
    var linhas = texto.trim().split(/\r?\n/);
    var colunas = linhas[0].split(",");
    var dados = [];

    for (var i = 1; i < linhas.length; i++) {
        var valores = linhas[i].split(",");
        var registro = {};

        for (var j = 0; j < colunas.length; j++) {
            registro[colunas[j]] = valores[j];
        }

        dados.push(registro);
    }

    return dados;
}

// Mantém o caminho configurado (ex.: gold/1/atual/...) e troca apenas a empresa.
// Assim, cada empresa consulta os próprios arquivos Gold.
function chaveS3DaEmpresa(idEmpresa, chaveConfigurada, nomeArquivo) {
    var partes = String(chaveConfigurada || "").split("/");
    var indiceGold = partes.lastIndexOf("gold");

    if (indiceGold !== -1 && partes[indiceGold + 2] === "atual") {
        partes[indiceGold + 1] = String(idEmpresa);
        return partes.join("/");
    }

    var prefixo = process.env.GOLD_PREFIX || "gold/";

    if (!prefixo.endsWith("/")) {
        prefixo += "/";
    }

    return prefixo + idEmpresa + "/atual/" + nomeArquivo;
}

async function lerCsv(nomeArquivo, chaveS3) {
    if (!process.env.BUCKET_GOLD) {
        throw new Error("BUCKET_GOLD não foi configurado.");
    }

    if (!chaveS3) {
        throw new Error("Chave S3 não configurada para " + nomeArquivo + ".");
    }

    var aws = require("@aws-sdk/client-s3");
    var cliente = new aws.S3Client({ region: process.env.AWS_REGION });

    try {
        var comando = new aws.GetObjectCommand({
            Bucket: process.env.BUCKET_GOLD,
            Key: chaveS3
        });
        var resposta = await cliente.send(comando);
        var texto = await resposta.Body.transformToString();

        return transformarCsv(texto);
    } catch (erro) {
        // Empresas ainda sem arquivos Gold não devem derrubar a dashboard.
        if (erro.name === "NoSuchKey" || erro.$metadata?.httpStatusCode === 404) {
            return [];
        }

        throw erro;
    } finally {
        cliente.destroy();
    }
}
// Busco no banco os hostnames dos servidores encontrados nos registros do CSV.
async function incluirNomeDosServidores(registros) {
    var ids = [];

    for (var i = 0; i < registros.length; i++) {
        var id = Number(registros[i].servidor_id);
//verifico se id é um número inteiro válido e seguro.
        if (Number.isSafeInteger(id) && id > 0 && ids.indexOf(id) === -1) {
            ids.push(id);
        }
    }

    var servidores = [];
//  // Consulto a tabela equipamentos somente se houver IDs válidos.
    // Os IDs são validados acima antes de serem inseridos na consulta.
    if (ids.length > 0) {
        servidores = await database.executar(`
            SELECT id_equipamentos, hostname
            FROM equipamentos
            WHERE id_equipamentos IN (${ids.join(",")})
        `);
    }

    var registrosComNome = [];

    for (var i = 0; i < registros.length; i++) {
        var nomeServidor = "Servidor " + registros[i].servidor_id;

        for (var j = 0; j < servidores.length; j++) {
    // Procuro o hostname correspondente a cada servidor_id do CSV.
            if (String(servidores[j].id_equipamentos) === String(registros[i].servidor_id)) {
                nomeServidor = servidores[j].hostname;
                break;
            }
        }
// Mantém os dados originais do CSV e acrescenta o nome do servidor.
        registrosComNome.push({
            ...registros[i],
            nome_servidor: nomeServidor
        });
    }

    return registrosComNome;
}
function idEmpresaSeguro(valor) {
    var id = Number(valor);

    // Valido antes de interpolar na consulta.
    if (!Number.isSafeInteger(id) || id <= 0) {
        throw new Error("Identificador de empresa inválido.");
    }

    return id;
}

// Busca os IDs dos servidores (equipamentos) que pertencem à empresa.
async function buscarIdsServidoresDaEmpresa(idEmpresa) {
    var id = idEmpresaSeguro(idEmpresa);

    var linhas = await database.executar(`
        SELECT id_equipamentos
        FROM equipamentos
        WHERE fk_empresa = ${id}
    `);

    return linhas.map(function (linha) {
        return String(linha.id_equipamentos);
    });
}

// Mantém só os registros dos servidores da empresa.
function filtrarPorServidores(registros, idsServidores) {
    var permitidos = new Set(idsServidores.map(String));

    return registros.filter(function (registro) {
        return permitidos.has(String(registro.servidor_id));
    });
}

// Lê as métricas da empresa e acrescenta o hostname de cada servidor.
async function buscarMetricas(idEmpresa, idsServidores) {
    var id = idEmpresaSeguro(idEmpresa);
    var arquivos = [
        {
            nome: "resumo_metricas.csv",
            chave: process.env.GOLD_RESUMO_METRICAS
        },
        {
            nome: "resumo_metricas_1h.csv",
            chave: process.env.GOLD_RESUMO_METRICAS_1H
        },
        {
            nome: "resumo_metricas_6h.csv",
            chave: process.env.GOLD_RESUMO_METRICAS_6H
        }
    ];

    // Lê os três CSVs em paralelo; a ordem do array é preservada.
    var conjuntos = await Promise.all(
        arquivos.map(function (arquivo) {
            var chave = chaveS3DaEmpresa(id, arquivo.chave, arquivo.nome);
            return lerCsv(arquivo.nome, chave);
        })
    );

    var registros = [];
    // Set evita a busca linear (O(n²)) em dezenas de milhares de linhas.
    var chavesAdicionadas = new Set();

    // Priorizo o CSV principal; depois 1h e 6h se houver linhas duplicadas.
    for (var i = 0; i < conjuntos.length; i++) {
        for (var j = 0; j < conjuntos[i].length; j++) {
            var linha = conjuntos[i][j];
            var chaveRegistro =
                linha.servidor_id + "|" +
                linha.tipo + "|" +
                linha.inicio_periodo;

            if (!chavesAdicionadas.has(chaveRegistro)) {
                chavesAdicionadas.add(chaveRegistro);
                registros.push(linha);
            }
        }
    }

    return incluirNomeDosServidores(filtrarPorServidores(registros, idsServidores));
}

async function buscaProcessos(idEmpresa, idsServidores) {
    var id = idEmpresaSeguro(idEmpresa);
    var chave = chaveS3DaEmpresa(
        id,
        process.env.GOLD_RESUMO_PROCESSOS,
        "resumo_processos.csv"
    );
    var registros = await lerCsv("resumo_processos.csv", chave);

    return incluirNomeDosServidores(filtrarPorServidores(registros, idsServidores));
}

module.exports = {
    buscarIdsServidoresDaEmpresa,
    buscarMetricas,
    buscaProcessos
};