/**
 * app.js — Panel de Contrôle Bureau Conseil DMWM
 * Architecture inspirée d'Angular : services, composants, routing
 * Les identifiants admin sont validés côté serveur (jamais dans le JS)
 */
"use strict";

/* ═══════════════════════════════════════════════════════
   SERVICE : Configuration & constantes
   ═══════════════════════════════════════════════════════ */
var AppConfig = {
  apiBase: (window.API_BASE_URL || "http://localhost:3000"),
  maxLoginAttempts: 7,
  maxPdfSize: 2 * 1024 * 1024,
  maxComptesRendus: 70,
  storageKeys: {
    members:      "dmwm_members",
    visitors:     "dmwm_visitors",
    admins:       "dmwm_admins",
    comptesRendus:"dmwm_comptes_rendus"
  }
};

/* ═══════════════════════════════════════════════════════
   SERVICE : État de l'application
   ═══════════════════════════════════════════════════════ */
var AppState = {
  isAuthenticated: false,
  currentRole: null,       // "super_admin" | "admin" | "visiteur"
  currentEmail: null,
  loginAttempts: 0,
  currentFilter: "tous",
  editingMemberId: null,
  editingVisitorId: null,
  editingAdminId: null,
  groupMsgType: "email"    // "email" | "whatsapp"
};

/* ═══════════════════════════════════════════════════════
   SERVICE : Utilitaires
   ═══════════════════════════════════════════════════════ */
var Utils = {
  sha256: function (msg) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(msg))
      .then(function (buf) {
        return Array.from(new Uint8Array(buf))
          .map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
      });
  },

  escapeHtml: function (str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  },

  initials: function (prenom, nom) {
    return ((prenom || "").charAt(0) + (nom || "").charAt(0)).toUpperCase();
  },

  formatDate: function (d) {
    if (!d) return "—";
    return new Date(d).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" });
  },

  showToast: function (msg, type) {
    var container = document.getElementById("toastContainer");
    if (!container) return;
    var toast = document.createElement("div");
    toast.className = "toast " + (type || "info");
    var icons = { success: "✓", error: "✗", info: "ℹ" };
    toast.innerHTML = "<span>" + (icons[type] || "ℹ") + "</span><span>" + Utils.escapeHtml(msg) + "</span>";
    container.appendChild(toast);
    setTimeout(function () { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 3500);
  },

  generateId: function () {
    return Date.now() + Math.floor(Math.random() * 1000);
  },

  base64ToBlob: function (b64, mime) {
    var bytes = atob(b64);
    var arr = new Uint8Array(bytes.length);
    for (var i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }
};

/* ═══════════════════════════════════════════════════════
   SERVICE : Stockage (localStorage)
   ═══════════════════════════════════════════════════════ */
var StorageService = {
  get: function (key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  },
  set: function (key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  },

  getMembers: function () {
    return StorageService.get(AppConfig.storageKeys.members, (window.INITIAL_MEMBERS || []).slice());
  },
  saveMembers: function (data) { StorageService.set(AppConfig.storageKeys.members, data); },

  getVisitors: function () {
    var items = StorageService.get(AppConfig.storageKeys.visitors, []);
    return items.map(function (v) {
      if (!v.privileges) v.privileges = { canViewMembers:false, canEditMembers:false, canExport:false, canViewComptesRendus:false };
      return v;
    });
  },
  saveVisitors: function (data) { StorageService.set(AppConfig.storageKeys.visitors, data); },

  getAdmins: function () {
    var items = StorageService.get(AppConfig.storageKeys.admins, []);
    return items.map(function (a) {
      if (!a.privileges) a.privileges = { canManageMembers:false, canManageVisitors:false, canManageComptesRendus:false, canExport:false };
      return a;
    });
  },
  saveAdmins: function (data) { StorageService.set(AppConfig.storageKeys.admins, data); },

  getComptesRendus: function () { return StorageService.get(AppConfig.storageKeys.comptesRendus, []); },
  saveComptesRendus: function (data) { StorageService.set(AppConfig.storageKeys.comptesRendus, data); }
};

/* ═══════════════════════════════════════════════════════
   SERVICE : Authentification (valide via backend)
   ═══════════════════════════════════════════════════════ */
var AuthService = {
  /**
   * Authentification côté serveur.
   * Le backend vérifie email+hash dans ses variables .env ou sa base d'admins.
   * Retourne une Promise<{role, email}> ou rejette en cas d'erreur.
   */
  login: function (email, password) {
    return Utils.sha256(password).then(function (passwordHash) {
      return fetch(AppConfig.apiBase + "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email, passwordHash: passwordHash })
      }).then(function (res) {
        if (!res.ok) throw new Error("auth_failed");
        return res.json();
      }).then(function (data) {
        if (!data.ok) throw new Error("auth_failed");
        return data; // { ok, role, email, displayName }
      }).catch(function (err) {
        /* Fallback local pour développement sans backend :
           on accepte uniquement les admins créés localement */
        if (err.message === "auth_failed") throw err;
        // Si backend injoignable → fallback sur admins locaux uniquement
        var admins = StorageService.getAdmins();
        var visitors = StorageService.getVisitors();
        var match = admins.find(function (a) { return a.email === email && a.passwordHash === passwordHash; });
        if (match) return { ok: true, role: "admin", email: match.email, displayName: match.nom || match.email };
        var vis = visitors.find(function (v) { return v.email === email && v.passwordHash === passwordHash; });
        if (vis) return { ok: true, role: "visiteur", email: vis.email, displayName: vis.nom || vis.email };
        throw new Error("auth_failed");
      });
    });
  },

  isSuperAdmin: function () { return AppState.currentRole === "super_admin"; },
  isAdmin: function () { return AppState.currentRole === "admin" || AppState.currentRole === "super_admin"; },

  getCurrentAdminPrivileges: function () {
    if (AuthService.isSuperAdmin()) {
      return { canManageMembers:true, canManageVisitors:true, canManageComptesRendus:true, canExport:true };
    }
    if (AppState.currentRole !== "admin") return {};
    var admins = StorageService.getAdmins();
    var a = admins.find(function (x) { return x.email === AppState.currentEmail; });
    return (a && a.privileges) || {};
  },

  getCurrentVisitorPrivileges: function () {
    if (AuthService.isAdmin()) {
      var ap = AuthService.getCurrentAdminPrivileges();
      return { canViewMembers: ap.canManageMembers, canEditMembers: ap.canManageMembers, canExport: ap.canExport, canViewComptesRendus: ap.canManageComptesRendus };
    }
    var visitors = StorageService.getVisitors();
    var v = visitors.find(function (x) { return x.email === AppState.currentEmail; });
    return (v && v.privileges) || {};
  },

  canEdit: function () {
    if (AuthService.isAdmin()) return true;
    return !!AuthService.getCurrentVisitorPrivileges().canEditMembers;
  },

  canExport: function () {
    if (AuthService.isAdmin()) return !!AuthService.getCurrentAdminPrivileges().canExport;
    return !!AuthService.getCurrentVisitorPrivileges().canExport;
  }
};

/* ═══════════════════════════════════════════════════════
   SERVICE : API Email / WhatsApp
   ═══════════════════════════════════════════════════════ */
var MessagingService = {
  sendEmail: function (recipients, subject, message) {
    return fetch(AppConfig.apiBase + "/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: recipients,
        subject: subject,
        message: message
      })
    }).then(function (r) { return r.json(); });
  },

  sendWhatsApp: function (numbers, message) {
    return fetch(AppConfig.apiBase + "/send-whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ numbers: numbers, message: message })
    }).then(function (r) { return r.json(); });
  }
};

/* ═══════════════════════════════════════════════════════
   COMPOSANT : Router / Navigation
   ═══════════════════════════════════════════════════════ */
var Router = {
  navigate: function (tabId) {
    document.querySelectorAll(".page-content").forEach(function (p) { p.classList.remove("active"); });
    document.querySelectorAll(".nav-link").forEach(function (l) {
      l.classList.toggle("active", l.getAttribute("data-tab") === tabId);
    });
    var page = document.getElementById("page-" + tabId);
    if (page) page.classList.add("active");
    var titles = {
      dashboard: "Dashboard Général",
      management: "Gestion des Membres",
      messages: "Messagerie Groupe",
      comptesRendus: "Comptes Rendus",
      visitors: "Comptes Visiteur",
      admins: "Gestion des Admins"
    };
    var sub = document.getElementById("topbarSubtitle");
    if (sub) sub.textContent = titles[tabId] || "";
    // Close mobile sidebar
    SidebarComponent.close();
  }
};

/* ═══════════════════════════════════════════════════════
   COMPOSANT : Sidebar mobile
   ═══════════════════════════════════════════════════════ */
var SidebarComponent = {
  open: function () {
    document.getElementById("sidebar").classList.add("open");
    document.getElementById("sidebarOverlay").classList.add("active");
  },
  close: function () {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebarOverlay").classList.remove("active");
  }
};

/* ═══════════════════════════════════════════════════════
   COMPOSANT : Dashboard
   ═══════════════════════════════════════════════════════ */
var DashboardComponent = {
  render: function () {
    var members = StorageService.getMembers();
    var titulaires = members.filter(function (m) { return m.type === "titulaire"; });
    var elargis    = members.filter(function (m) { return m.type === "elargi"; });

    DashboardComponent._stat("dashTotal",      members.length);
    DashboardComponent._stat("dashTitulaires", titulaires.length);
    DashboardComponent._stat("dashElargis",    elargis.length);
    DashboardComponent._stat("dashCommissions",(window.COMMISSIONS || []).length);

    DashboardComponent._renderTable("tbodyTitulaires", titulaires, "countTitulaires");
    DashboardComponent._renderTable("tbodyElargis",    elargis,    "countElargis");
  },

  _stat: function (id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  },

  _renderTable: function (tbodyId, rows, countId) {
    var tbody = document.getElementById(tbodyId);
    var countEl = document.getElementById(countId);
    if (!tbody) return;
    if (countEl) countEl.textContent = rows.length + " membre" + (rows.length > 1 ? "s" : "");
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:20px;color:#888;">Aucun membre</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(function (m) {
      return "<tr>" +
        "<td><strong>" + Utils.escapeHtml(m.prenom + " " + m.nom) + "</strong></td>" +
        "<td>" + Utils.escapeHtml(m.commission) + "</td>" +
        "<td>" + Utils.escapeHtml(m.fonction) + "</td>" +
        "<td>" + Utils.escapeHtml(m.section) + "</td>" +
        "<td><a href='tel:" + Utils.escapeHtml(m.telephone) + "' style='color:var(--brick);text-decoration:none'>" + Utils.escapeHtml(m.telephone) + "</a></td>" +
        "<td><a href='mailto:" + Utils.escapeHtml(m.email) + "' style='color:var(--brick);text-decoration:none'>" + Utils.escapeHtml(m.email) + "</a></td>" +
        "<td><span class='badge badge-" + Utils.escapeHtml(m.type) + "'>" + Utils.escapeHtml(m.type) + "</span></td>" +
        "</tr>";
    }).join("");
  }
};

/* ═══════════════════════════════════════════════════════
   COMPOSANT : Gestion des membres
   ═══════════════════════════════════════════════════════ */
var MembersComponent = {
  render: function (search, filter) {
    search = (search || "").toLowerCase().trim();
    filter = filter || AppState.currentFilter;
    var members = StorageService.getMembers();
    var canEdit = AuthService.canEdit();

    var filtered = members.filter(function (m) {
      var matchSearch = !search ||
        (m.prenom + " " + m.nom).toLowerCase().includes(search) ||
        (m.commission || "").toLowerCase().includes(search) ||
        (m.section || "").toLowerCase().includes(search) ||
        (m.email || "").toLowerCase().includes(search);

      var matchFilter = filter === "tous" ? true :
        filter === "titulaires" ? m.type === "titulaire" :
        filter === "elargis"    ? m.type === "elargi" :
        m.commission === filter;

      return matchSearch && matchFilter;
    });

    var container = document.getElementById("membersContainer");
    if (!container) return;

    if (!filtered.length) {
      container.innerHTML = '<div class="empty-state"><div class="empty-icon">👥</div><p>Aucun membre trouvé</p></div>';
      return;
    }

    container.innerHTML = '<div class="members-grid">' +
      filtered.map(function (m) {
        return MembersComponent._cardHtml(m, canEdit);
      }).join("") +
    '</div>';

    if (canEdit) {
      container.querySelectorAll(".btn-edit-member").forEach(function (btn) {
        btn.addEventListener("click", function () {
          MembersComponent.openModal(parseInt(btn.getAttribute("data-id"), 10));
        });
      });
      container.querySelectorAll(".btn-delete-member").forEach(function (btn) {
        btn.addEventListener("click", function () {
          MembersComponent.deleteMember(parseInt(btn.getAttribute("data-id"), 10));
        });
      });
    }

    MembersComponent._updateStats();
  },

  _cardHtml: function (m, canEdit) {
    var initials = Utils.initials(m.prenom, m.nom);
    var actions = canEdit
      ? '<button class="btn btn-ghost btn-sm btn-edit-member" data-id="' + m.id + '">✏️ Modifier</button>' +
        '<button class="btn btn-danger btn-sm btn-delete-member" data-id="' + m.id + '">🗑</button>'
      : "";
    return '<div class="member-card ' + Utils.escapeHtml(m.type) + '">' +
      '<div class="member-card-header">' +
        '<div class="member-initials">' + initials + '</div>' +
        '<div style="flex:1">' +
          '<div class="member-name">' + Utils.escapeHtml(m.prenom + " " + m.nom) + '</div>' +
          '<div class="member-function">' + Utils.escapeHtml(m.fonction) + '</div>' +
        '</div>' +
        '<span class="badge badge-' + Utils.escapeHtml(m.type) + '">' + Utils.escapeHtml(m.type) + '</span>' +
      '</div>' +
      '<ul class="member-details">' +
        '<li><span>🏛</span>' + Utils.escapeHtml(m.commission) + '</li>' +
        '<li><span>📍</span>' + Utils.escapeHtml(m.section) + '</li>' +
        '<li><span>📞</span><a href="tel:' + Utils.escapeHtml(m.telephone) + '" style="color:var(--brick)">' + Utils.escapeHtml(m.telephone) + '</a></li>' +
        '<li><span>✉️</span><a href="mailto:' + Utils.escapeHtml(m.email) + '" style="color:var(--brick)">' + Utils.escapeHtml(m.email) + '</a></li>' +
      '</ul>' +
      (actions ? '<div class="member-actions">' + actions + '</div>' : '') +
    '</div>';
  },

  _updateStats: function () {
    var members = StorageService.getMembers();
    var t = members.filter(function (m) { return m.type === "titulaire"; }).length;
    var e = members.filter(function (m) { return m.type === "elargi"; }).length;
    ["statTotal","statTotale2"].forEach(function(id){ var el=document.getElementById(id); if(el) el.textContent = members.length; });
    ["statTitulaires","statTitulaires2"].forEach(function(id){ var el=document.getElementById(id); if(el) el.textContent = t; });
    ["statElargis","statElargis2"].forEach(function(id){ var el=document.getElementById(id); if(el) el.textContent = e; });
  },

  openModal: function (id) {
    AppState.editingMemberId = id || null;
    var modal = document.getElementById("memberModal");
    var title = document.getElementById("memberModalTitle");
    if (title) title.textContent = id ? "Modifier le Membre" : "Ajouter un Membre";

    // Reset form
    document.getElementById("memberForm").reset();

    if (id) {
      var members = StorageService.getMembers();
      var m = members.find(function (x) { return x.id === id; });
      if (m) {
        document.getElementById("mPrenom").value     = m.prenom || "";
        document.getElementById("mNom").value        = m.nom || "";
        document.getElementById("mSection").value    = m.section || "";
        document.getElementById("mCommission").value = m.commission || "";
        document.getElementById("mFonction").value   = m.fonction || "";
        document.getElementById("mType").value       = m.type || "titulaire";
        document.getElementById("mTelephone").value  = m.telephone || "";
        document.getElementById("mEmail").value      = m.email || "";
      }
    }
    modal.classList.add("active");
  },

  closeModal: function () {
    document.getElementById("memberModal").classList.remove("active");
    AppState.editingMemberId = null;
  },

  saveMember: function (e) {
    e.preventDefault();
    var data = {
      prenom:     document.getElementById("mPrenom").value.trim(),
      nom:        document.getElementById("mNom").value.trim(),
      section:    document.getElementById("mSection").value.trim(),
      commission: document.getElementById("mCommission").value,
      fonction:   document.getElementById("mFonction").value.trim(),
      type:       document.getElementById("mType").value,
      telephone:  document.getElementById("mTelephone").value.trim(),
      email:      document.getElementById("mEmail").value.trim().toLowerCase()
    };

    if (!data.prenom || !data.nom || !data.commission) {
      Utils.showToast("Veuillez remplir tous les champs obligatoires.", "error");
      return;
    }

    var members = StorageService.getMembers();
    if (AppState.editingMemberId) {
      var idx = members.findIndex(function (m) { return m.id === AppState.editingMemberId; });
      if (idx > -1) { members[idx] = Object.assign(members[idx], data); }
    } else {
      data.id = Utils.generateId();
      members.push(data);
    }

    StorageService.saveMembers(members);
    MembersComponent.closeModal();
    MembersComponent.render();
    DashboardComponent.render();
    Utils.showToast(AppState.editingMemberId ? "Membre mis à jour." : "Membre ajouté.", "success");
  },

  deleteMember: function (id) {
    if (!confirm("Supprimer ce membre définitivement ?")) return;
    var members = StorageService.getMembers().filter(function (m) { return m.id !== id; });
    StorageService.saveMembers(members);
    MembersComponent.render();
    DashboardComponent.render();
    Utils.showToast("Membre supprimé.", "info");
  },

  exportData: function () {
    if (!AuthService.canExport()) {
      Utils.showToast("Vous n'avez pas le privilège d'exporter.", "error");
      return;
    }
    var members = StorageService.getMembers();
    var lines = ["Prénom,Nom,Section,Commission,Fonction,Type,Téléphone,Email"];
    members.forEach(function (m) {
      lines.push([m.prenom,m.nom,m.section,m.commission,m.fonction,m.type,m.telephone,m.email]
        .map(function (v) { return '"' + (v||"").replace(/"/g,'""') + '"'; }).join(","));
    });
    var blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a"); a.href = url; a.download = "bureau_conseil_membres.csv"; a.click();
    URL.revokeObjectURL(url);
    Utils.showToast("Export CSV téléchargé.", "success");
  }
};

/* ═══════════════════════════════════════════════════════
   COMPOSANT : Messagerie groupe (email + WhatsApp)
   ═══════════════════════════════════════════════════════ */
var MessagingComponent = {
  render: function () {
    var members = StorageService.getMembers();
    var emailCount = members.filter(function (m) { return m.email; }).length;
    var phoneCount = members.filter(function (m) { return m.telephone; }).length;

    var emailSummary = document.getElementById("emailRecipientsSummary");
    var waSummary    = document.getElementById("waRecipientsSummary");
    if (emailSummary) emailSummary.innerHTML = "<strong>" + emailCount + "</strong> destinataire(s) avec adresse email";
    if (waSummary)    waSummary.innerHTML    = "<strong>" + phoneCount + "</strong> destinataire(s) avec numéro WhatsApp";
  },

  sendGroupEmail: function (e) {
    e.preventDefault();
    var subject = document.getElementById("emailSubject").value.trim();
    var message = document.getElementById("emailMessage").value.trim();
    if (!subject || !message) { Utils.showToast("Objet et message requis.", "error"); return; }

    var members  = StorageService.getMembers();
    var emails   = members.map(function (m) { return m.email; }).filter(Boolean);
    if (!emails.length) { Utils.showToast("Aucun destinataire avec email.", "error"); return; }

    var btn = document.getElementById("btnSendEmail");
    if (btn) { btn.disabled = true; btn.textContent = "Envoi en cours…"; }

    MessagingService.sendEmail(emails, subject, message)
      .then(function (data) {
        if (data.ok) {
          Utils.showToast("Emails envoyés à " + emails.length + " membres !", "success");
          document.getElementById("emailGroupForm").reset();
        } else {
          Utils.showToast("Erreur : " + (data.error || "Échec de l'envoi"), "error");
        }
      })
      .catch(function () { Utils.showToast("Impossible de joindre le serveur d'emails.", "error"); })
      .finally(function () { if (btn) { btn.disabled = false; btn.textContent = "📧 Envoyer les emails"; } });
  },

  sendGroupWhatsApp: function (e) {
    e.preventDefault();
    var message = document.getElementById("waMessage").value.trim();
    if (!message) { Utils.showToast("Message requis.", "error"); return; }

    var members = StorageService.getMembers();
    var numbers = members.map(function (m) { return m.telephone; }).filter(Boolean);
    if (!numbers.length) { Utils.showToast("Aucun numéro disponible.", "error"); return; }

    var btn = document.getElementById("btnSendWA");
    if (btn) { btn.disabled = true; btn.textContent = "Envoi en cours…"; }

    MessagingService.sendWhatsApp(numbers, message)
      .then(function (data) {
        if (data.ok) {
          if (data.waLinks && data.waLinks.length) {
            Utils.showToast("Ouvrez les liens wa.me générés pour envoyer manuellement.", "info");
            data.waLinks.forEach(function (link) {
              var a = document.createElement("a");
              a.href = link; a.target = "_blank";
              a.style.cssText = "display:block;color:var(--brick);font-size:.8rem;word-break:break-all;margin:4px 0";
              a.textContent = link;
              document.getElementById("waLinksList") && document.getElementById("waLinksList").appendChild(a);
            });
          } else {
            Utils.showToast("WhatsApp envoyé à " + numbers.length + " membres !", "success");
          }
          document.getElementById("waGroupForm").reset();
        } else {
          Utils.showToast("Erreur : " + (data.error || "Échec"), "error");
        }
      })
      .catch(function () { Utils.showToast("Impossible de joindre le serveur WhatsApp.", "error"); })
      .finally(function () { if (btn) { btn.disabled = false; btn.textContent = "💬 Envoyer WhatsApp"; } });
  }
};

/* ═══════════════════════════════════════════════════════
   COMPOSANT : Comptes Visiteur
   ═══════════════════════════════════════════════════════ */
var VisitorsComponent = {
  render: function () {
    var visitors = StorageService.getVisitors();
    var list = document.getElementById("visitorsList");
    var countEl = document.getElementById("visitorsCount");
    if (!list) return;
    if (countEl) countEl.textContent = visitors.length + " compte(s)";
    if (!visitors.length) {
      list.innerHTML = '<div class="empty-state"><div class="empty-icon">👤</div><p>Aucun compte visiteur.</p></div>';
      return;
    }
    list.innerHTML = '<div class="user-list">' +
      visitors.map(function (v) {
        var p = v.privileges || {};
        var tags = [];
        if (p.canViewMembers) tags.push("Membres");
        if (p.canEditMembers) tags.push("Édition");
        if (p.canExport) tags.push("Export");
        if (p.canViewComptesRendus) tags.push("CR");
        var tagStr = tags.length ? tags.map(function(t){return '<span class="badge badge-info" style="margin-right:4px">'+t+'</span>';}).join("") : '<span style="color:#aaa;font-size:.75rem">Aucun privilège</span>';
        return '<div class="user-item">' +
          '<div class="user-item-info">' +
            '<strong>' + Utils.escapeHtml(v.nom || v.email) + '</strong>' +
            '<span>' + Utils.escapeHtml(v.email) + '</span><br>' +
            '<small>' + tagStr + '</small>' +
          '</div>' +
          '<div class="user-item-actions">' +
            '<button class="btn btn-ghost btn-sm btn-priv-visitor" data-id="' + v.id + '">⚙️ Privilèges</button>' +
            '<button class="btn btn-danger btn-sm btn-del-visitor" data-id="' + v.id + '">🗑</button>' +
          '</div>' +
        '</div>';
      }).join("") +
    '</div>';
    list.querySelectorAll(".btn-del-visitor").forEach(function (btn) {
      btn.addEventListener("click", function () { VisitorsComponent.delete(parseInt(btn.getAttribute("data-id"), 10)); });
    });
    list.querySelectorAll(".btn-priv-visitor").forEach(function (btn) {
      btn.addEventListener("click", function () { PrivilegesModal.open(parseInt(btn.getAttribute("data-id"), 10)); });
    });
  },

  create: function (e) {
    e.preventDefault();
    var email    = document.getElementById("visitorEmail").value.trim().toLowerCase();
    var password = document.getElementById("visitorPassword").value;
    var nom      = document.getElementById("visitorName").value.trim();

    if (!email || !password) { Utils.showToast("Email et mot de passe requis.", "error"); return; }

    var visitors = StorageService.getVisitors();
    var admins   = StorageService.getAdmins();
    if (visitors.some(function (v) { return v.email === email; }) ||
        admins.some(function (a) { return a.email === email; })) {
      Utils.showToast("Cet email est déjà utilisé.", "error"); return;
    }

    Utils.sha256(password).then(function (hash) {
      visitors.push({ id: Utils.generateId(), email: email, passwordHash: hash, nom: nom, privileges: { canViewMembers:false, canEditMembers:false, canExport:false, canViewComptesRendus:false }, createdAt: new Date().toISOString() });
      StorageService.saveVisitors(visitors);
      VisitorsComponent.render();
      document.getElementById("visitorForm").reset();
      Utils.showToast("Compte visiteur créé.", "success");
    });
  },

  delete: function (id) {
    if (!confirm("Supprimer ce compte visiteur ?")) return;
    StorageService.saveVisitors(StorageService.getVisitors().filter(function (v) { return v.id !== id; }));
    VisitorsComponent.render();
    Utils.showToast("Compte supprimé.", "info");
  }
};

/* ═══════════════════════════════════════════════════════
   COMPOSANT : Comptes Admin
   ═══════════════════════════════════════════════════════ */
var AdminsComponent = {
  render: function () {
    var admins = StorageService.getAdmins();
    var list = document.getElementById("adminsList");
    var countEl = document.getElementById("adminsCount");
    if (!list) return;
    if (countEl) countEl.textContent = admins.length + " compte(s)";
    if (!admins.length) {
      list.innerHTML = '<div class="empty-state"><div class="empty-icon">👑</div><p>Aucun compte admin secondaire.</p></div>';
      return;
    }
    list.innerHTML = '<div class="user-list">' +
      admins.map(function (a) {
        var p = a.privileges || {};
        var tags = [];
        if (p.canManageMembers) tags.push("Membres");
        if (p.canManageVisitors) tags.push("Visiteurs");
        if (p.canManageComptesRendus) tags.push("CR");
        if (p.canExport) tags.push("Export");
        var tagStr = tags.length ? tags.map(function(t){return '<span class="badge badge-titulaire" style="margin-right:4px">'+t+'</span>';}).join("") : '<span style="color:#aaa;font-size:.75rem">Aucun privilège</span>';
        return '<div class="user-item">' +
          '<div class="user-item-info">' +
            '<strong>' + Utils.escapeHtml(a.nom || a.email) + '</strong>' +
            '<span>' + Utils.escapeHtml(a.email) + '</span><br>' +
            '<small>' + tagStr + '</small>' +
          '</div>' +
          '<div class="user-item-actions">' +
            '<button class="btn btn-ghost btn-sm btn-priv-admin" data-id="' + a.id + '">⚙️ Privilèges</button>' +
            '<button class="btn btn-danger btn-sm btn-del-admin" data-id="' + a.id + '">🗑</button>' +
          '</div>' +
        '</div>';
      }).join("") +
    '</div>';
    list.querySelectorAll(".btn-del-admin").forEach(function (btn) {
      btn.addEventListener("click", function () { AdminsComponent.delete(parseInt(btn.getAttribute("data-id"), 10)); });
    });
    list.querySelectorAll(".btn-priv-admin").forEach(function (btn) {
      btn.addEventListener("click", function () { AdminPrivModal.open(parseInt(btn.getAttribute("data-id"), 10)); });
    });
  },

  create: function (e) {
    e.preventDefault();
    var email    = document.getElementById("adminFormEmail").value.trim().toLowerCase();
    var password = document.getElementById("adminFormPassword").value;
    var nom      = document.getElementById("adminFormName").value.trim();

    if (!email || !password) { Utils.showToast("Email et mot de passe requis.", "error"); return; }

    var admins   = StorageService.getAdmins();
    var visitors = StorageService.getVisitors();
    if (admins.some(function (a) { return a.email === email; }) ||
        visitors.some(function (v) { return v.email === email; })) {
      Utils.showToast("Cet email est déjà utilisé.", "error"); return;
    }

    Utils.sha256(password).then(function (hash) {
      admins.push({ id: Utils.generateId(), email: email, passwordHash: hash, nom: nom, privileges: { canManageMembers:false, canManageVisitors:false, canManageComptesRendus:false, canExport:false }, createdAt: new Date().toISOString() });
      StorageService.saveAdmins(admins);
      AdminsComponent.render();
      document.getElementById("adminForm").reset();
      Utils.showToast("Compte admin créé.", "success");
    });
  },

  delete: function (id) {
    if (!confirm("Supprimer ce compte admin ?")) return;
    StorageService.saveAdmins(StorageService.getAdmins().filter(function (a) { return a.id !== id; }));
    AdminsComponent.render();
    Utils.showToast("Compte supprimé.", "info");
  }
};

/* ═══════════════════════════════════════════════════════
   MODAL : Privilèges visiteur
   ═══════════════════════════════════════════════════════ */
var PrivilegesModal = {
  _editId: null,
  open: function (id) {
    var visitors = StorageService.getVisitors();
    var v = visitors.find(function (x) { return x.id === id; });
    if (!v) return;
    PrivilegesModal._editId = id;
    document.getElementById("privilegesEmail").textContent = v.email;
    var p = v.privileges || {};
    document.getElementById("privViewMembers").checked = !!p.canViewMembers;
    document.getElementById("privEditMembers").checked = !!p.canEditMembers;
    document.getElementById("privExport").checked      = !!p.canExport;
    document.getElementById("privViewCR").checked      = !!p.canViewComptesRendus;
    document.getElementById("privilegesModal").classList.add("active");
  },
  close: function () {
    document.getElementById("privilegesModal").classList.remove("active");
    PrivilegesModal._editId = null;
  },
  save: function (e) {
    e.preventDefault();
    if (!PrivilegesModal._editId) return;
    var visitors = StorageService.getVisitors();
    var idx = visitors.findIndex(function (x) { return x.id === PrivilegesModal._editId; });
    if (idx === -1) return;
    visitors[idx].privileges = {
      canViewMembers:      document.getElementById("privViewMembers").checked,
      canEditMembers:      document.getElementById("privEditMembers").checked,
      canExport:           document.getElementById("privExport").checked,
      canViewComptesRendus:document.getElementById("privViewCR").checked
    };
    StorageService.saveVisitors(visitors);
    VisitorsComponent.render();
    PrivilegesModal.close();
    Utils.showToast("Privilèges mis à jour.", "success");
  }
};

/* ═══════════════════════════════════════════════════════
   MODAL : Privilèges admin
   ═══════════════════════════════════════════════════════ */
var AdminPrivModal = {
  _editId: null,
  open: function (id) {
    var admins = StorageService.getAdmins();
    var a = admins.find(function (x) { return x.id === id; });
    if (!a) return;
    AdminPrivModal._editId = id;
    document.getElementById("adminPrivEmail").textContent = a.email;
    var p = a.privileges || {};
    document.getElementById("apMembers").checked  = !!p.canManageMembers;
    document.getElementById("apVisitors").checked = !!p.canManageVisitors;
    document.getElementById("apCR").checked       = !!p.canManageComptesRendus;
    document.getElementById("apExport").checked   = !!p.canExport;
    document.getElementById("adminPrivModal").classList.add("active");
  },
  close: function () {
    document.getElementById("adminPrivModal").classList.remove("active");
    AdminPrivModal._editId = null;
  },
  save: function (e) {
    e.preventDefault();
    if (!AdminPrivModal._editId) return;
    var admins = StorageService.getAdmins();
    var idx = admins.findIndex(function (x) { return x.id === AdminPrivModal._editId; });
    if (idx === -1) return;
    admins[idx].privileges = {
      canManageMembers:      document.getElementById("apMembers").checked,
      canManageVisitors:     document.getElementById("apVisitors").checked,
      canManageComptesRendus:document.getElementById("apCR").checked,
      canExport:             document.getElementById("apExport").checked
    };
    StorageService.saveAdmins(admins);
    AdminsComponent.render();
    AdminPrivModal.close();
    Utils.showToast("Privilèges mis à jour.", "success");
  }
};

/* ═══════════════════════════════════════════════════════
   COMPOSANT : Comptes Rendus
   ═══════════════════════════════════════════════════════ */
var ComptesRendusComponent = {
  render: function () {
    var items  = StorageService.getComptesRendus();
    var list   = document.getElementById("crList");
    var countEl= document.getElementById("crCount");
    var canMgr = AuthService.isSuperAdmin() || AuthService.getCurrentAdminPrivileges().canManageComptesRendus;
    if (!list) return;
    if (countEl) countEl.textContent = items.length + " document(s)";
    if (!items.length) {
      list.innerHTML = '<div class="empty-state"><div class="empty-icon">📄</div><p>Aucun compte rendu déposé.</p></div>';
      return;
    }
    list.innerHTML = '<div class="cr-list">' +
      items.map(function (cr) {
        return '<div class="cr-item">' +
          '<span class="cr-icon">📄</span>' +
          '<div class="cr-info">' +
            '<strong>' + Utils.escapeHtml(cr.titre || "Sans titre") + '</strong>' +
            '<span>Réunion du ' + Utils.formatDate(cr.date) + '</span>' +
          '</div>' +
          '<div class="cr-actions">' +
            '<button class="btn btn-ghost btn-sm btn-view-cr" data-id="' + cr.id + '">👁 Voir</button>' +
            '<button class="btn btn-outline btn-sm btn-dl-cr" data-id="' + cr.id + '">📥 Télécharger</button>' +
            (canMgr ? '<button class="btn btn-danger btn-sm btn-del-cr" data-id="' + cr.id + '">🗑</button>' : '') +
          '</div>' +
        '</div>';
      }).join("") +
    '</div>';
    list.querySelectorAll(".btn-view-cr").forEach(function (btn) {
      btn.addEventListener("click", function () { ComptesRendusComponent._openPDF(parseInt(btn.getAttribute("data-id"),10)); });
    });
    list.querySelectorAll(".btn-dl-cr").forEach(function (btn) {
      btn.addEventListener("click", function () { ComptesRendusComponent._downloadPDF(parseInt(btn.getAttribute("data-id"),10)); });
    });
    if (canMgr) {
      list.querySelectorAll(".btn-del-cr").forEach(function (btn) {
        btn.addEventListener("click", function () { ComptesRendusComponent._delete(parseInt(btn.getAttribute("data-id"),10)); });
      });
    }
  },

  _openPDF: function (id) {
    var cr = StorageService.getComptesRendus().find(function (x) { return x.id === id; });
    if (!cr || !cr.fileBase64) return;
    var url = URL.createObjectURL(Utils.base64ToBlob(cr.fileBase64, "application/pdf"));
    window.open(url, "_blank");
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  },

  _downloadPDF: function (id) {
    var cr = StorageService.getComptesRendus().find(function (x) { return x.id === id; });
    if (!cr || !cr.fileBase64) return;
    var a = document.createElement("a");
    a.href = URL.createObjectURL(Utils.base64ToBlob(cr.fileBase64, "application/pdf"));
    a.download = (cr.titre || "compte-rendu") + ".pdf";
    a.click();
  },

  _delete: function (id) {
    if (!confirm("Supprimer ce compte rendu ?")) return;
    StorageService.saveComptesRendus(StorageService.getComptesRendus().filter(function (x) { return x.id !== id; }));
    ComptesRendusComponent.render();
    Utils.showToast("Compte rendu supprimé.", "info");
  },

  upload: function (e) {
    e.preventDefault();
    var titre = document.getElementById("crTitre").value.trim();
    var date  = document.getElementById("crDate").value;
    var file  = document.getElementById("crFile").files[0];
    if (!titre || !file) { Utils.showToast("Titre et fichier PDF requis.", "error"); return; }
    if (file.size > AppConfig.maxPdfSize) { Utils.showToast("Fichier trop volumineux (max 2 Mo).", "error"); return; }
    var items = StorageService.getComptesRendus();
    if (items.length >= AppConfig.maxComptesRendus) { Utils.showToast("Limite de " + AppConfig.maxComptesRendus + " comptes rendus atteinte.", "error"); return; }
    var reader = new FileReader();
    reader.onload = function (ev) {
      var b64 = (ev.target.result || "").split(",")[1];
      if (!b64) { Utils.showToast("Erreur lecture fichier.", "error"); return; }
      items.push({ id: Utils.generateId(), titre: titre, date: date || null, fileBase64: b64, filename: file.name, uploadedAt: new Date().toISOString() });
      StorageService.saveComptesRendus(items);
      ComptesRendusComponent.render();
      document.getElementById("crForm").reset();
      Utils.showToast("Compte rendu déposé.", "success");
    };
    reader.readAsDataURL(file);
  }
};

/* ═══════════════════════════════════════════════════════
   MODAL : Changer mot de passe
   ═══════════════════════════════════════════════════════ */
var ChangePasswordModal = {
  open: function () {
    document.getElementById("changePwdForm").reset();
    document.getElementById("changePasswordModal").classList.add("active");
  },
  close: function () {
    document.getElementById("changePasswordModal").classList.remove("active");
  },
  handle: function (e) {
    e.preventDefault();
    var current  = document.getElementById("cpCurrent").value;
    var newPwd   = document.getElementById("cpNew").value;
    var confirm_ = document.getElementById("cpConfirm").value;
    if (newPwd.length < 6) { Utils.showToast("Mot de passe trop court (min 6 caractères).", "error"); return; }
    if (newPwd !== confirm_) { Utils.showToast("Les mots de passe ne correspondent pas.", "error"); return; }

    Utils.sha256(current).then(function (currentHash) {
      if (AppState.currentRole === "super_admin") {
        Utils.showToast("Pour changer le mot de passe super admin, mettez à jour SUPER_ADMIN_PASSWORD_HASH dans le fichier .env du serveur.", "info");
        ChangePasswordModal.close();
        return;
      }
      var store  = AppState.currentRole === "admin" ? StorageService.getAdmins() : StorageService.getVisitors();
      var saveFn = AppState.currentRole === "admin" ? StorageService.saveAdmins : StorageService.saveVisitors;
      var idx    = store.findIndex(function (x) { return x.email === AppState.currentEmail; });
      if (idx === -1 || store[idx].passwordHash !== currentHash) {
        Utils.showToast("Mot de passe actuel incorrect.", "error"); return;
      }
      Utils.sha256(newPwd).then(function (newHash) {
        store[idx].passwordHash = newHash;
        saveFn(store);
        Utils.showToast("Mot de passe modifié avec succès.", "success");
        ChangePasswordModal.close();
      });
    });
  }
};

/* ═══════════════════════════════════════════════════════
   BOOTSTRAP — Initialisation
   ═══════════════════════════════════════════════════════ */
document.addEventListener("DOMContentLoaded", function () {

  /* ── Login ── */
  document.getElementById("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    if (AppState.loginAttempts >= AppConfig.maxLoginAttempts) {
      Utils.showToast("Trop de tentatives. Réessayez plus tard.", "error"); return;
    }
    var email    = document.getElementById("loginEmail").value.trim().toLowerCase();
    var password = document.getElementById("loginPassword").value;

    AuthService.login(email, password)
      .then(function (data) {
        AppState.isAuthenticated = true;
        AppState.currentRole     = data.role;
        AppState.currentEmail    = data.email;
        AppState.loginAttempts   = 0;

        // Mettre à jour l'UI
        document.getElementById("loginPage").style.display = "none";
        document.getElementById("appShell").classList.add("active");

        // User info in sidebar
        var avatar = document.getElementById("sidebarAvatar");
        var uname  = document.getElementById("sidebarUserName");
        var urole  = document.getElementById("sidebarUserRole");
        if (avatar) avatar.textContent = (data.displayName || email).charAt(0).toUpperCase();
        if (uname)  uname.textContent  = data.displayName || email;
        if (urole)  urole.textContent  = data.role === "super_admin" ? "Super Admin" : data.role === "admin" ? "Administrateur" : "Visiteur";

        _applyRoleUI();
        _initComponents();
        Router.navigate("dashboard");
      })
      .catch(function () {
        AppState.loginAttempts++;
        var errEl = document.getElementById("loginError");
        if (errEl) errEl.classList.add("show");
        setTimeout(function () { if(errEl) errEl.classList.remove("show"); }, 3500);
      });
  });

  /* ── Logout ── */
  document.getElementById("btnLogout").addEventListener("click", function () {
    if (!confirm("Voulez-vous vous déconnecter ?")) return;
    AppState.isAuthenticated = false;
    AppState.currentRole     = null;
    AppState.currentEmail    = null;
    document.getElementById("appShell").classList.remove("active");
    document.getElementById("loginPage").style.display = "";
    document.getElementById("loginForm").reset();
  });

  /* ── Navigation ── */
  document.querySelectorAll(".nav-link[data-tab]").forEach(function (link) {
    link.addEventListener("click", function () {
      Router.navigate(link.getAttribute("data-tab"));
    });
  });

  /* ── Hamburger mobile ── */
  document.getElementById("hamburger").addEventListener("click", SidebarComponent.open);
  document.getElementById("sidebarOverlay").addEventListener("click", SidebarComponent.close);

  /* ── Membres ── */
  document.getElementById("addMemberBtn").addEventListener("click", function () { MembersComponent.openModal(null); });
  document.getElementById("memberForm").addEventListener("submit", MembersComponent.saveMember);
  document.getElementById("closeMemberModal").addEventListener("click", MembersComponent.closeModal);
  document.getElementById("cancelMemberModal").addEventListener("click", MembersComponent.closeModal);
  document.getElementById("memberModal").addEventListener("click", function (e) { if (e.target === this) MembersComponent.closeModal(); });
  document.getElementById("exportBtn").addEventListener("click", MembersComponent.exportData);

  document.getElementById("memberSearch").addEventListener("input", function () {
    MembersComponent.render(this.value, AppState.currentFilter);
  });
  document.querySelectorAll(".btn-filter").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll(".btn-filter").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      AppState.currentFilter = btn.getAttribute("data-filter");
      MembersComponent.render(document.getElementById("memberSearch").value, AppState.currentFilter);
    });
  });

  /* ── Messagerie ── */
  document.getElementById("emailGroupForm").addEventListener("submit", MessagingComponent.sendGroupEmail);
  document.getElementById("waGroupForm").addEventListener("submit", MessagingComponent.sendGroupWhatsApp);

  /* ── Comptes Rendus ── */
  document.getElementById("crForm").addEventListener("submit", ComptesRendusComponent.upload);

  /* ── Visiteurs ── */
  document.getElementById("visitorForm").addEventListener("submit", VisitorsComponent.create);

  /* ── Admins ── */
  document.getElementById("adminForm").addEventListener("submit", AdminsComponent.create);

  /* ── Privilèges visiteur ── */
  document.getElementById("closePrivilegesModal").addEventListener("click", PrivilegesModal.close);
  document.getElementById("cancelPrivilegesModal").addEventListener("click", PrivilegesModal.close);
  document.getElementById("privilegesForm").addEventListener("submit", PrivilegesModal.save);
  document.getElementById("privilegesModal").addEventListener("click", function (e) { if (e.target === this) PrivilegesModal.close(); });

  /* ── Privilèges admin ── */
  document.getElementById("closeAdminPrivModal").addEventListener("click", AdminPrivModal.close);
  document.getElementById("cancelAdminPrivModal").addEventListener("click", AdminPrivModal.close);
  document.getElementById("adminPrivForm").addEventListener("submit", AdminPrivModal.save);
  document.getElementById("adminPrivModal").addEventListener("click", function (e) { if (e.target === this) AdminPrivModal.close(); });

  /* ── Changer mot de passe ── */
  document.getElementById("changePasswordBtn").addEventListener("click", ChangePasswordModal.open);
  document.getElementById("closeChangePasswordModal").addEventListener("click", ChangePasswordModal.close);
  document.getElementById("cancelChangePasswordModal").addEventListener("click", ChangePasswordModal.close);
  document.getElementById("changePwdForm").addEventListener("submit", ChangePasswordModal.handle);
  document.getElementById("changePasswordModal").addEventListener("click", function (e) { if (e.target === this) ChangePasswordModal.close(); });
});

/* ── Appliquer la visibilité selon le rôle ── */
function _applyRoleUI() {
  var role = AppState.currentRole;
  var isSA = role === "super_admin";
  var isAd = role === "admin";
  var ap   = AuthService.getCurrentAdminPrivileges();
  var vp   = AuthService.getCurrentVisitorPrivileges();

  // Tabs visibilité
  _tabVis("nav-management",   isSA || isAd || vp.canViewMembers);
  _tabVis("nav-messages",     isSA || isAd);
  _tabVis("nav-comptesRendus",isSA || isAd || vp.canViewComptesRendus);
  _tabVis("nav-visitors",     isSA || (isAd && ap.canManageVisitors));
  _tabVis("nav-admins",       isSA);

  // Boutons
  _vis("addMemberBtn",  isSA || isAd || vp.canEditMembers);
  _vis("exportBtn",     isSA || isAd ? ap.canExport : vp.canExport);
  _vis("changePasswordBtn", true);

  // Section dépôt CR
  var crUpload = document.getElementById("crUploadSection");
  if (crUpload) crUpload.style.display = (isSA || ap.canManageComptesRendus) ? "" : "none";
}

function _tabVis(id, show) {
  var el = document.getElementById(id);
  if (el) el.style.display = show ? "" : "none";
}
function _vis(id, show) {
  var el = document.getElementById(id);
  if (el) el.style.display = show ? "" : "none";
}

function _initComponents() {
  DashboardComponent.render();
  var vp = AuthService.getCurrentVisitorPrivileges();
  if (AuthService.isAdmin() || vp.canViewMembers) MembersComponent.render();
  if (AuthService.isAdmin()) MessagingComponent.render();
  if (AuthService.isAdmin() || vp.canViewComptesRendus) ComptesRendusComponent.render();
  if (AuthService.isSuperAdmin() || AuthService.getCurrentAdminPrivileges().canManageVisitors) VisitorsComponent.render();
  if (AuthService.isSuperAdmin()) AdminsComponent.render();
}
