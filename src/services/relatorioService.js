const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFile } = require("child_process");

function executarMaven(caminhoJson, opcoes, callback) {

    let comandoMaven = process.env.MAVEN_CMD ||
        (process.platform === "win32" ? "mvn.cmd" : "mvn");

    if (process.platform === "win32") {

        let comando = '"' + comandoMaven + '" ' +
            'compile exec:java ' +
            '"-Dexec.args=' + caminhoJson + '"';

        execFile(
            process.env.ComSpec || "cmd.exe",
            ["/d", "/s", "/c", '"' + comando + '"'],
            Object.assign({}, opcoes, {
                windowsVerbatimArguments: true
            }),
            callback
        );

        return;
    }

    execFile(
        comandoMaven,
        [
            "compile",
            "exec:java",
            "-Dexec.args=" + caminhoJson
        ],
        opcoes,
        callback
    );
}

function gerarRelatorio(dados) {

    return new Promise(function (resolve, reject) {

        let pastaJava = process.env.JAVA_RELATORIOS_PATH;

        if (!pastaJava) {
            reject(new Error("Caminho do Java não configurado."));
            return;
        }

        if (!fs.existsSync(path.join(pastaJava, "pom.xml"))) {
            reject(new Error(
                "Projeto Java de relatórios não encontrado em JAVA_RELATORIOS_PATH."
            ));
            return;
        }

        let pastaTemporaria = fs.mkdtempSync(
            path.join(os.tmpdir(), "streamguard-")
        );

        let caminhoJson = path.join(
            pastaTemporaria,
            "dados-relatorio.json"
        );

        try {

            fs.writeFileSync(
                caminhoJson,
                JSON.stringify(dados, null, 4),
                "utf8"
            );

            executarMaven(
                caminhoJson,
                {
                    cwd: pastaJava,
                    timeout: 300000,
                    maxBuffer: 10 * 1024 * 1024
                },
                function (erro, stdout, stderr) {

                    fs.rmSync(pastaTemporaria, {
                        recursive: true,
                        force: true
                    });

                    if (erro) {
                        console.error(stderr);
                        reject(erro);
                        return;
                    }

                    let linhas = stdout.split("\n");

                    let caminhoPdf = "";

                    for (let linha of linhas) {

                        if (linha.startsWith("ARQUIVO_PDF=")) {

                            caminhoPdf = linha.replace(
                                "ARQUIVO_PDF=",
                                ""
                            ).trim();
                        }
                    }

                    if (!caminhoPdf || !fs.existsSync(caminhoPdf)) {

                        reject(new Error("PDF não encontrado."));
                        return;
                    }

                    resolve(caminhoPdf);
                }
            );

        } catch (erro) {

            fs.rmSync(pastaTemporaria, {
                recursive: true,
                force: true
            });

            reject(erro);
        }
    });
}

module.exports = {
    gerarRelatorio
};