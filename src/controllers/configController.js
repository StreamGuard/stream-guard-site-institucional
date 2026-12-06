var configModel = require("../models/configModel");

var PERMISSOES_VALIDAS = [1, 2, 3, 4];
var TIPOS_COMPONENTE = ["CPU", "RAM", "Armazenamento", "Rede"];

async function perfilPermitido(idEmpresa, idPermissao) {
    if (PERMISSOES_VALIDAS.indexOf(idPermissao) === -1) return false;
    if (idPermissao !== 1) return true;

    var resultado = await configModel.empresaTemRoot(idEmpresa);
    return Number(resultado[0].total) > 0;
}

function idValido(valor) {
    var numero = Number(valor);
    return Number.isInteger(numero) && numero > 0;
}

function intervaloValido(valor) {
    if (typeof valor !== "number" && typeof valor !== "string") return false;
    var texto = String(valor).trim();
    if (!/^\d+$/.test(texto)) return false;
    var numero = Number(texto);
    return Number.isSafeInteger(numero) && numero > 0;
}

function lerLimite(valor) {
    if (valor === undefined || valor === null || (typeof valor === "string" && valor.trim() === "")) {
        return { valido: true, valor: null };
    }
    if (typeof valor !== "number" && typeof valor !== "string") {
        return { valido: false };
    }

    var texto = String(valor).trim();
    if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(texto)) {
        return { valido: false };
    }

    var numero = Number(texto);
    if (!Number.isFinite(numero) || numero > 99999999.99) {
        return { valido: false };
    }
    return { valido: true, valor: numero };
}

function validarLimites(limiteMaximo, limiteMinimo, unidade) {
    var maximo = lerLimite(limiteMaximo);
    var minimo = lerLimite(limiteMinimo);
    if (!maximo.valido || !minimo.valido) {
        return { mensagem: "Os limites devem ser números válidos e não negativos." };
    }
    if (minimo.valor !== null && maximo.valor !== null && minimo.valor > maximo.valor) {
        return { mensagem: "O limite mínimo não pode ser maior que o limite máximo." };
    }
    if (String(unidade).trim() === "%" &&
        ((maximo.valor !== null && maximo.valor > 100) || (minimo.valor !== null && minimo.valor > 100))) {
        return { mensagem: "Limites percentuais devem estar entre 0 e 100." };
    }
    return { maximo: maximo.valor, minimo: minimo.valor };
}

// Componentes

function nomeComponenteValido(nome) {
    return nome.length > 0 && nome.length <= 40;
}

async function listarComponentes(req, res) {
    var idEmpresa = Number(req.params.idEmpresa);
    if (!idValido(idEmpresa)) return res.status(400).json({ mensagem: "Empresa inválida." });

    try {
        var resultado = await configModel.listarComponentes(idEmpresa);
        res.status(200).json(resultado);
    } catch (erro) {
        console.error("Erro ao listar componentes:", erro);
        res.status(500).json({ mensagem: "Erro ao listar componentes." });
    }
}

async function cadastrarComponente(req, res) {
    var idEmpresa = Number(req.body.idEmpresa);
    var nome = String(req.body.nome || "").trim();
    var tipo = String(req.body.tipo || "").trim();
    var ativo = req.body.ativo === undefined || req.body.ativo === null ? 1 : (req.body.ativo ? 1 : 0);

    if (!idValido(idEmpresa) || !nomeComponenteValido(nome)) {
        return res.status(400).json({ mensagem: "Informe o nome do componente (até 40 caracteres)." });
    }
    if (TIPOS_COMPONENTE.indexOf(tipo) === -1) {
        return res.status(400).json({ mensagem: "Tipo de componente inválido." });
    }

    try {
        await configModel.cadastrarComponente(idEmpresa, nome, tipo, ativo);
        res.status(201).json({ mensagem: "Componente cadastrado com sucesso." });
    } catch (erro) {
        console.error("Erro ao cadastrar componente:", erro);
        if (erro.code === "COMPONENTE_DUPLICADO") return res.status(409).json({ mensagem: erro.message });
        res.status(500).json({ mensagem: "Erro ao cadastrar componente." });
    }
}

async function editarComponente(req, res) {
    var idVinculo = Number(req.params.idVinculo);
    var idEmpresa = Number(req.body.idEmpresa);
    var nome = String(req.body.nome || "").trim();
    var ativo = req.body.ativo === undefined || req.body.ativo === null ? null : (req.body.ativo ? 1 : 0);

    if (!idValido(idVinculo) || !idValido(idEmpresa) || !nomeComponenteValido(nome)) {
        return res.status(400).json({ mensagem: "Dados obrigatórios não informados." });
    }

    try {
        var resultado = await configModel.editarComponente(idVinculo, idEmpresa, nome, ativo);
        if (!resultado) return res.status(404).json({ mensagem: "Componente não encontrado." });
        res.status(200).json({ mensagem: "Componente atualizado com sucesso." });
    } catch (erro) {
        console.error("Erro ao editar componente:", erro);
        if (erro.code === "COMPONENTE_DUPLICADO" || erro.code === "COMPONENTE_COMPARTILHADO") {
            return res.status(409).json({ mensagem: erro.message });
        }
        res.status(500).json({ mensagem: "Erro ao editar componente." });
    }
}

async function excluirComponente(req, res) {
    var idVinculo = Number(req.params.idVinculo);
    var idEmpresa = Number(req.body && req.body.idEmpresa);
    if (!idValido(idVinculo) || !idValido(idEmpresa)) {
        return res.status(400).json({ mensagem: "Dados obrigatórios não informados." });
    }

    try {
        var resultado = await configModel.excluirComponente(idVinculo, idEmpresa);
        if (!resultado) return res.status(404).json({ mensagem: "Componente não encontrado." });
        res.status(200).json({ mensagem: "Componente removido com sucesso." });
    } catch (erro) {
        console.error("Erro ao excluir componente:", erro);
        res.status(500).json({ mensagem: "Erro ao excluir componente." });
    }
}

// ---------- Funcionários ----------

function listarFuncionarios(req, res) {
    var idEmpresa = Number(req.params.idEmpresa);
    if (!idValido(idEmpresa)) return res.status(400).json({ mensagem: "Empresa inválida." });

    configModel.listarFuncionarios(idEmpresa)
        .then(function (resultado) {
            res.status(200).json(resultado);
        })
        .catch(function (erro) {
            console.error("Erro ao listar funcionários:", erro);
            res.status(500).json({ mensagem: "Erro ao listar funcionários." });
        });
}

function buscarFuncionario(req, res) {
    var idUsuario = Number(req.params.idUsuario);
    var idEmpresa = Number(req.query.idEmpresa);
    if (!idValido(idUsuario) || !idValido(idEmpresa)) {
        return res.status(400).json({ mensagem: "Dados obrigatórios não informados." });
    }

    configModel.buscarFuncionario(idUsuario, idEmpresa)
        .then(function (resultado) {
            if (resultado.length === 0) return res.status(404).json({ mensagem: "Funcionário não encontrado." });
            res.status(200).json(resultado[0]);
        })
        .catch(function (erro) {
            console.error("Erro ao buscar funcionário:", erro);
            res.status(500).json({ mensagem: "Erro ao buscar funcionário." });
        });
}

async function cadastrarFuncionario(req, res) {
    var idEmpresa = Number(req.body.idEmpresa);
    var idPermissao = Number(req.body.idPermissao);
    var nome = String(req.body.nome || "").trim();
    var email = String(req.body.email || "").trim();
    var senha = String(req.body.senha || "");
    var cargo = String(req.body.cargo || "").trim();

    if (!idValido(idEmpresa) || !nome || !email || !senha || !idValido(idPermissao)) {
        return res.status(400).json({ mensagem: "Preencha os campos obrigatórios." });
    }
    if (senha.length < 8) {
        return res.status(400).json({ mensagem: "A senha precisa ter pelo menos 8 caracteres." });
    }

    try {
        if (!(await perfilPermitido(idEmpresa, idPermissao))) {
            return res.status(400).json({ mensagem: "Perfil inválido para esta empresa." });
        }
        await configModel.cadastrarFuncionario(idEmpresa, nome, email, senha, idPermissao, cargo);
        res.status(201).json({ mensagem: "Funcionário cadastrado com sucesso." });
    } catch (erro) {
        console.error("Erro ao cadastrar funcionário:", erro);
        if (erro.code === "ER_DUP_ENTRY") return res.status(409).json({ mensagem: "Este e-mail já está cadastrado." });
        res.status(500).json({ mensagem: "Erro ao cadastrar funcionário." });
    }
}

async function editarFuncionario(req, res) {
    var idUsuario = Number(req.params.idUsuario);
    var idEmpresa = Number(req.body.idEmpresa);
    var idPermissao = Number(req.body.idPermissao);
    var nome = String(req.body.nome || "").trim();
    var email = String(req.body.email || "").trim();
    var cargo = String(req.body.cargo || "").trim();

    // se o front não mandar "ativo", mantém o valor que já está no banco (antes virava 0)
    var ativo = req.body.ativo === undefined || req.body.ativo === null
        ? null
        : (req.body.ativo ? 1 : 0);

    if (!idValido(idUsuario) || !idValido(idEmpresa) || !nome || !email || !idValido(idPermissao)) {
        return res.status(400).json({ mensagem: "Preencha os campos obrigatórios." });
    }

    try {
        if (!(await perfilPermitido(idEmpresa, idPermissao))) {
            return res.status(400).json({ mensagem: "Perfil inválido para esta empresa." });
        }
        var resultado = await configModel.editarFuncionario(idUsuario, idEmpresa, nome, email, idPermissao, ativo, cargo);
        if (resultado.affectedRows === 0) return res.status(404).json({ mensagem: "Funcionário não encontrado." });
        res.status(200).json({ mensagem: "Funcionário atualizado com sucesso." });
    } catch (erro) {
        console.error("Erro ao editar funcionário:", erro);
        if (erro.code === "ER_DUP_ENTRY") return res.status(409).json({ mensagem: "Este e-mail já está cadastrado." });
        res.status(500).json({ mensagem: "Erro ao editar funcionário." });
    }
}

async function excluirFuncionario(req, res) {
    var idUsuario = Number(req.params.idUsuario);
    var idEmpresa = Number(req.body.idEmpresa);
    if (!idValido(idUsuario) || !idValido(idEmpresa)) {
        return res.status(400).json({ mensagem: "Dados obrigatórios não informados." });
    }

    try {
        var resultado = await configModel.excluirFuncionario(idUsuario, idEmpresa);
        if (resultado.affectedRows === 0) return res.status(404).json({ mensagem: "Funcionário não encontrado." });
        res.status(200).json({ mensagem: "Funcionário removido com sucesso." });
    } catch (erro) {
        console.error("Erro ao excluir funcionário:", erro);
        res.status(500).json({ mensagem: "Erro ao excluir funcionário." });
    }
}

// ---------- Métricas ----------

async function listarMetricas(req, res) {
    var idEmpresa = Number(req.params.idEmpresa);
    if (!idValido(idEmpresa)) return res.status(400).json({ mensagem: "Empresa inválida." });

    try {
        var resultado = await configModel.listarMetricas(idEmpresa);
        res.status(200).json(resultado);
    } catch (erro) {
        console.error("Erro ao listar métricas:", erro);
        res.status(500).json({ mensagem: "Erro ao listar métricas." });
    }
}

async function listarMetricasAlertas(req, res) {
    var idEmpresa = Number(req.params.idEmpresa);
    if (!idValido(idEmpresa)) return res.status(400).json({ mensagem: "Empresa inválida." });

    try {
        var resultado = await configModel.listarMetricasAlertas(idEmpresa);
        return res.status(200).json(resultado);
    } catch (erro) {
        console.error("Erro ao listar configurações de alerta:", erro);
        return res.status(500).json({ mensagem: "Erro ao listar configurações de alerta." });
    }
}

async function cadastrarMetrica(req, res) {
    var idEmpresa = Number(req.body.idEmpresa);
    var nome = String(req.body.nome || "").trim();
    var unidade = String(req.body.unidade || "").trim();
    var intervalo = req.body.intervalo === undefined || req.body.intervalo === null ? 15 : req.body.intervalo;
    var ativa = req.body.ativa ? 1 : 0;
    var tipoComponente = String(req.body.tipoComponente || "CPU").trim();
    var limiteMaximo = req.body.limiteMaximo;
    var limiteMinimo = req.body.limiteMinimo;

    if (!idValido(idEmpresa) || !nome || !unidade) {
        return res.status(400).json({ mensagem: "Preencha os campos obrigatórios da métrica." });
    }
    if (!intervaloValido(intervalo)) {
        return res.status(400).json({ mensagem: "Intervalo de coleta inválido." });
    }
    intervalo = Number(intervalo);
    if (TIPOS_COMPONENTE.indexOf(tipoComponente) === -1) {
        return res.status(400).json({ mensagem: "Tipo de componente inválido." });
    }

    var limites = validarLimites(limiteMaximo, limiteMinimo, unidade);
    if (limites.mensagem) return res.status(400).json({ mensagem: limites.mensagem });

    try {
        await configModel.cadastrarMetrica(idEmpresa, nome, unidade, intervalo, ativa, tipoComponente, limites.maximo, limites.minimo);
        res.status(201).json({ mensagem: "Métrica cadastrada com sucesso." });
    } catch (erro) {
        console.error("Erro ao cadastrar métrica:", erro);
        res.status(500).json({ mensagem: "Erro ao cadastrar métrica." });
    }
}

async function editarMetrica(req, res) {
    var idMetrica = Number(req.params.idMetrica);
    var idEquipamentoComponente = req.body.idEquipamentoComponente ? Number(req.body.idEquipamentoComponente) : null;
    var nome = String(req.body.nome || "").trim();
    var unidade = String(req.body.unidade || "").trim();
    var intervalo = req.body.intervalo === undefined || req.body.intervalo === null ? 15 : req.body.intervalo;
    var ativa = req.body.ativa ? 1 : 0;
    var tipoComponente = String(req.body.tipoComponente || "").trim();

    if (!idValido(idMetrica) || !nome || !unidade) {
        return res.status(400).json({ mensagem: "Dados obrigatórios não informados." });
    }
    if (!intervaloValido(intervalo)) {
        return res.status(400).json({ mensagem: "Intervalo de coleta inválido." });
    }
    intervalo = Number(intervalo);
    if (tipoComponente && TIPOS_COMPONENTE.indexOf(tipoComponente) === -1) {
        return res.status(400).json({ mensagem: "Tipo de componente inválido." });
    }

    try {
        var resultado = await configModel.editarMetrica(idMetrica, nome, unidade, intervalo, ativa, tipoComponente, idEquipamentoComponente);
        if (!resultado) return res.status(404).json({ mensagem: "Métrica não encontrada." });
        res.status(200).json({ mensagem: "Métrica atualizada com sucesso." });
    } catch (erro) {
        console.error("Erro ao editar métrica:", erro);
        res.status(500).json({ mensagem: "Erro ao editar métrica." });
    }
}

async function configurarLimites(req, res) {
    var idEmpresa = Number(req.body.idEmpresa);
    var idConfiguracao = Number(req.params.idConfiguracao);
    if ((typeof req.body.idEmpresa !== "number" && typeof req.body.idEmpresa !== "string") ||
        !Number.isSafeInteger(idEmpresa) || idEmpresa <= 0 ||
        !Number.isSafeInteger(idConfiguracao) || idConfiguracao <= 0 ||
        req.body.limiteMinimo === undefined || req.body.limiteMaximo === undefined) {
        return res.status(400).json({ mensagem: "Informe a empresa, a configuração e os dois campos de limite." });
    }

    var limites = validarLimites(req.body.limiteMaximo, req.body.limiteMinimo, "");
    if (limites.mensagem) return res.status(400).json({ mensagem: limites.mensagem });

    try {
        var configuracao = await configModel.configurarLimites(idEmpresa, idConfiguracao, limites.minimo, limites.maximo);
        if (!configuracao) return res.status(404).json({ mensagem: "Configuração de métrica não encontrada nesta empresa." });
        return res.status(200).json({ mensagem: "Limites de alerta salvos com sucesso.", ...configuracao });
    } catch (erro) {
        if (erro.code === "LIMITE_INVALIDO") return res.status(400).json({ mensagem: erro.message });
        console.error("Erro ao configurar limites de alerta:", erro);
        return res.status(500).json({ mensagem: "Erro ao salvar os limites de alerta." });
    }
}

async function configurarLimitePerdaPacotes(req, res) {
    var idEmpresa = Number(req.body.idEmpresa);
    var idConfiguracao = Number(req.params.idConfiguracao);
    if (!idValido(idEmpresa) || !idValido(idConfiguracao) || req.body.limiteMaximo === undefined) {
        return res.status(400).json({ mensagem: "Informe a configuração e o limite de perda de pacotes." });
    }

    var limites = validarLimites(req.body.limiteMaximo, null, "%");
    if (limites.mensagem) return res.status(400).json({ mensagem: limites.mensagem });

    try {
        var atualizada = await configModel.configurarLimitePerdaPacotes(idEmpresa, idConfiguracao, limites.maximo);
        if (!atualizada) return res.status(404).json({ mensagem: "Configuração de perda de pacotes não encontrada." });
        return res.status(200).json({ mensagem: "Limite atualizado com sucesso." });
    } catch (erro) {
        if (erro.code === "LIMITE_INVALIDO") return res.status(400).json({ mensagem: erro.message });
        console.error("Erro ao configurar limite de perda de pacotes:", erro);
        return res.status(500).json({ mensagem: "Erro ao atualizar limite de perda de pacotes." });
    }
}

async function salvarLimitesLote(req, res) {
    var corpo = req.body || {};
    var idEmpresa = Number(corpo.idEmpresa);
    var idServidor = corpo.servidorId;
    var todosServidores = idServidor === null;
    if (!idValido(idEmpresa) ||
        !Object.prototype.hasOwnProperty.call(corpo, "servidorId") ||
        (!todosServidores && !idValido(idServidor)) ||
        !Array.isArray(corpo.metricas) || corpo.metricas.length === 0) {
        return res.status(400).json({ mensagem: "Informe a empresa, o escopo dos servidores e as métricas do lote." });
    }

    var metricas = [];
    var ids = [];
    for (var i = 0; i < corpo.metricas.length; i++) {
        var metrica = corpo.metricas[i];
        var idMetrica = Number(metrica && metrica.idMetrica);
        if (!idValido(idMetrica) || ids.includes(idMetrica) ||
            metrica.limiteMinimo === undefined || metrica.limiteMaximo === undefined) {
            return res.status(400).json({ mensagem: "Há métricas duplicadas ou com dados inválidos no lote." });
        }
        ids.push(idMetrica);
        var limites = validarLimites(metrica.limiteMaximo, metrica.limiteMinimo, "");
        if (limites.mensagem) return res.status(400).json({ mensagem: limites.mensagem });
        metricas.push({
            idMetrica: idMetrica,
            limiteMinimo: limites.minimo,
            limiteMaximo: limites.maximo
        });
    }

    try {
        var resultado = await configModel.salvarLimitesLote(idEmpresa, todosServidores ? null : Number(idServidor), metricas);
        return res.status(200).json({
            mensagem: "Limites salvos para as métricas selecionadas.",
            ...resultado
        });
    } catch (erro) {
        if (erro.code === "LIMITE_INVALIDO") return res.status(400).json({ mensagem: erro.message });
        if (erro.code === "METRICA_NAO_ENCONTRADA") return res.status(404).json({ mensagem: erro.message });
        console.error("Erro ao salvar limites em lote:", erro);
        return res.status(500).json({ mensagem: "Erro ao salvar limites em lote." });
    }
}

async function excluirMetrica(req, res) {
    var idMetrica = Number(req.params.idMetrica);
    var idEquipamentoComponente = req.body && req.body.idEquipamentoComponente ? Number(req.body.idEquipamentoComponente) : null;

    if (!idValido(idMetrica)) {
        return res.status(400).json({ mensagem: "ID da métrica inválido." });
    }

    try {
        await configModel.excluirMetrica(idMetrica, idEquipamentoComponente);
        res.status(200).json({ mensagem: "Métrica removida com sucesso." });
    } catch (erro) {
        console.error("Erro ao excluir métrica:", erro);
        res.status(500).json({ mensagem: "Erro ao excluir métrica." });
    }
}

async function salvarTodasMetricas(req, res) {
    var metricasLista = req.body.metricas;
    if (!Array.isArray(metricasLista)) {
        return res.status(400).json({ mensagem: "Lista de métricas inválida." });
    }

    var invalida = metricasLista.some(function (m) {
        return !idValido(m.id) || !intervaloValido(m.intervalo);
    });
    if (invalida) {
        return res.status(400).json({ mensagem: "Há métricas com dados inválidos." });
    }

    try {
        await configModel.salvarTodasMetricas(metricasLista);
        res.status(200).json({ mensagem: "Configurações de métricas salvas com sucesso." });
    } catch (erro) {
        console.error("Erro ao salvar métricas:", erro);
        res.status(500).json({ mensagem: "Erro ao salvar métricas." });
    }
}

module.exports = {
    listarFuncionarios,
    buscarFuncionario,
    cadastrarFuncionario,
    editarFuncionario,
    excluirFuncionario,
    listarMetricas,
    listarMetricasAlertas,
    cadastrarMetrica,
    configurarLimites,
    configurarLimitePerdaPacotes,
    salvarLimitesLote,
    editarMetrica,
    excluirMetrica,
    salvarTodasMetricas,
    listarComponentes,
    cadastrarComponente,
    editarComponente,
    excluirComponente
};
