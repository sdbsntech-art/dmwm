/**
 * security.js — Module de sécurité léger
 * Notifications discrètes sans bloquer l'UX légitime.
 */
"use strict";

(function () {
  function showNotice() {
    var n = document.getElementById("securityNotice");
    if (!n) return;
    n.classList.add("show");
    setTimeout(function () { n.classList.remove("show"); }, 3000);
  }

  document.addEventListener("keydown", function (e) {
    // F12, Ctrl+Shift+I/J, Ctrl+U
    if (
      e.keyCode === 123 ||
      (e.ctrlKey && e.shiftKey && (e.keyCode === 73 || e.keyCode === 74)) ||
      (e.ctrlKey && e.keyCode === 85)
    ) {
      e.preventDefault();
      showNotice();
      return false;
    }
    // Ctrl+C/V/A hors champs de saisie
    if (e.ctrlKey && (e.keyCode === 67 || e.keyCode === 86 || e.keyCode === 65)) {
      if (!e.target.matches("input, textarea, select")) {
        e.preventDefault();
        showNotice();
        return false;
      }
    }
  }, true);

  document.addEventListener("contextmenu", function (e) {
    e.preventDefault();
    showNotice();
    return false;
  });
})();
