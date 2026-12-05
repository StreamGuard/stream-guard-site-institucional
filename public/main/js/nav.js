document.addEventListener("DOMContentLoaded", () => {
  const botaoMenu = document.getElementById("botao-menu");
  const menu = document.getElementById("menu");
  const botaoFechar = document.getElementById("botao-fechar");
  const fundoMenu = document.getElementById("fundo-menu");

  if (!botaoMenu || !menu || !botaoFechar || !fundoMenu) return;

  function abrirMenu() {
    menu.classList.add("aberto");
    botaoMenu.classList.add("aberto");
    fundoMenu.classList.add("aberto");
    botaoMenu.setAttribute("aria-expanded", "true");
    botaoMenu.setAttribute("aria-label", "Fechar menu");
    document.body.classList.add("menu-aberto");
  }

  function fecharMenu() {
    menu.classList.remove("aberto");
    botaoMenu.classList.remove("aberto");
    fundoMenu.classList.remove("aberto");
    botaoMenu.setAttribute("aria-expanded", "false");
    botaoMenu.setAttribute("aria-label", "Abrir menu");
    document.body.classList.remove("menu-aberto");
  }

  botaoMenu.addEventListener("click", () => {
    menu.classList.contains("aberto") ? fecharMenu() : abrirMenu();
  });

  botaoFechar.addEventListener("click", fecharMenu);
  fundoMenu.addEventListener("click", fecharMenu);

  document.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape") fecharMenu();
  });

  menu.querySelectorAll(".menu-link, .botoes-acesso a").forEach((link) => {
    link.addEventListener("click", fecharMenu);
  });
});
