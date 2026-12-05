var dashboard_analista_geralModel = require("../models/analistaModel");
var dashboardGeralModel = require("../models/dashboardGeralModel");

function erroHttp(status, mensagem) {
    var erro = new Error(mensagem);
    erro.status = status;
    return erro;
}

// Descobre de qual empresa são os dados.
// Usuário comum usa a empresa da própria conta; o root escolhe uma empresa (empresaId).
// O ID vem do navegador e serve só para filtrar a prévia, não é autenticação.
async function descobrirEmpresa(req) {
    var idUsuario = Number(req.query.usuarioId);

    if (!Number.isSafeInteger(idUsuario) || idUsuario <= 0) {
        throw erroHttp(400, "ID de usuário inválido.");
    }

    var usuarios = await dashboardGeralModel.buscarEmpresaDoUsuario(idUsuario);
    var vinculoUsuario = usuarios[0];

    if (!vinculoUsuario) {
        throw erroHttp(404, "Usuário ativo não encontrado no banco.");
    }

    var root = String(vinculoUsuario.permissao).toLowerCase() === "root" ||
        String(vinculoUsuario.email).toLowerCase().includes("@streamguard.com");

    if (!root) return vinculoUsuario;

    var idEmpresa = Number(req.query.empresaId);

    if (!Number.isSafeInteger(idEmpresa) || idEmpresa <= 0) {
        throw erroHttp(400, "Selecione uma empresa para consultar a dashboard.");
    }

    var empresas = await dashboardGeralModel.buscarEmpresaPorId(idEmpresa);

    if (!empresas[0]) {
        throw erroHttp(404, "Empresa não encontrada.");
    }

    return empresas[0];
}

async function buscar(req, res) {
    try {
        var empresa = await descobrirEmpresa(req);
        var idsServidores = await dashboard_analista_geralModel.buscarIdsServidoresDaEmpresa(empresa.id_empresa);

        // Busca métricas e processos em paralelo, já filtrados pelos servidores da empresa.
        var resultados = await Promise.all([
            dashboard_analista_geralModel.buscarMetricas(empresa.id_empresa, idsServidores),
            dashboard_analista_geralModel.buscaProcessos(empresa.id_empresa, idsServidores)
        ]);

        return res.status(200).json({
            empresa: {
                id: Number(empresa.id_empresa),
                nome: empresa.razao_social
            },
            metricas: resultados[0],
            processos: resultados[1]
        });
    } catch (erro) {
        if (erro.status) {
            return res.status(erro.status).json({ erro: erro.message });
        }

        console.error("Erro ao carregar a dashboard do analista:", erro.message);

        return res.status(500).json({
            erro: "Não foi possível carregar os dados da dashboard."
        });
    }
}

module.exports = {
    buscar
};
