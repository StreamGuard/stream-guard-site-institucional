var ambiente_processo = 'producao';

var caminho_env = ambiente_processo === 'desenvolvimento' ? '.env.dev' : '.env';
require("dotenv").config({ path: caminho_env });

var jiraRouter = require("./src/routes/jira");
// Acima, temos o uso do operador ternário para definir o caminho do arquivo .env
// A sintaxe do operador ternário é: condição ? valor_se_verdadeiro : valor_se_falso

var express = require("express");
var cors = require("cors");
var path = require("path");
var PORTA_APP = process.env.APP_PORT || 3000;
var HOST_APP = process.env.APP_HOST || "localhost";

var app = express();

var dashboard_analista_geralRouter = require("./src/routes/analista_geral");
var indexRouter = require("./src/routes/index");
var clientesRouter = require("./src/routes/clientes");
var dataLakeRouter = require("./src/routes/dataLake");
var adminRouter = require("./src/routes/admin");
var alertaRouter = require("./src/routes/alerta");
var configRouter = require("./src/routes/config");
var perfilRouter = require("./src/routes/perfil");
var usuariosRouter = require("./src/routes/usuarios");
var servidoresRouter = require("./src/routes/servidores")
var empresasRouter = require("./src/routes/empresas");
var dashboardGeralRouter = require("./src/routes/dashboardGeral");
var gestorRouter = require("./src/routes/gestor");
var capturaRouter = require("./src/routes/captura");

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cors());

app.use(express.static(path.join(__dirname, "public")));
app.use("/clientes", clientesRouter);
app.use("/dataLake", dataLakeRouter);
app.use("/admin", adminRouter);
app.use("/alerta", alertaRouter);
app.use("/config", configRouter);
app.use("/perfil", perfilRouter);
app.use("/api", jiraRouter);
app.use("/empresas", empresasRouter);
app.use("/dashboard-geral", dashboardGeralRouter);
app.use("/analista_geral",dashboard_analista_geralRouter);
app.use("/usuarios", usuariosRouter);
app.use("/servidores", servidoresRouter)
app.use("/gestor", gestorRouter);
app.use("/", capturaRouter);
app.use("/", indexRouter);


app.listen(PORTA_APP, function () {
    console.log(`
        ███████╗████████╗██████╗ ███████╗ █████╗ ███╗   ███╗
        ██╔════╝╚══██╔══╝██╔══██╗██╔════╝██╔══██╗████╗ ████║
        ███████╗   ██║   ██████╔╝█████╗  ███████║██╔████╔██║
        ╚════██║   ██║   ██╔══██╗██╔══╝  ██╔══██║██║╚██╔╝██║
        ███████║   ██║   ██║  ██║███████╗██║  ██║██║ ╚═╝ ██║
        ╚══════╝   ╚═╝   ╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝╚═╝     ╚═╝

         ██████╗ ██╗   ██╗ █████╗ ██████╗ ██████╗
        ██╔════╝ ██║   ██║██╔══██╗██╔══██╗██╔══██╗
        ██║  ███╗██║   ██║███████║██████╔╝██║  ██║
        ██║   ██║██║   ██║██╔══██║██╔══██╗██║  ██║
        ╚██████╔╝╚██████╔╝██║  ██║██║  ██║██████╔╝
        ╚═════╝  ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚═════╝

        Servidor do Stream Guard já está rodando!
        Acesse: http://${HOST_APP}:${PORTA_APP}

        Ambiente: ${ambiente_processo}

        Desenvolvimento -> banco local
        Produção        -> banco remoto

        Para alterar o ambiente, comente ou descomente
        as linhas 1 ou 2 no arquivo 'app.js'
    `);
});