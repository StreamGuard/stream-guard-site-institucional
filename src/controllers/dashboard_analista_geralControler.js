var dashboard_analista_geralModel = require("../models/dashboard_analista_geralModel");

async function buscar(req,res){
    try{
    // Busca métricas e processos em paralelo para não somar os tempos.
    var resultados = await Promise.all([
        dashboard_analista_geralModel.buscarMetricas(),
        dashboard_analista_geralModel.buscaProcessos()
    ]);

    var metricas = resultados[0];
    var processos = resultados[1];

    return res.status(200).json({
        metricas: metricas,
        processos: processos
    
    });
}catch(erro){
    console.error("Erro ao ler os CSVs:", erro.message);

    return res.status(500).json({
erro: "Não foi possível carregar os dados da dashboard."
    });
    }

}

module.exports ={
    buscar
};