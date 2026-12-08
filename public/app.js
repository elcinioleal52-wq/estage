import { SearchableSelect } from "./searchable-select.js";

const app = document.querySelector("#app");
const toastRegion = document.querySelector("#toast-region");
const confirmDialog = document.querySelector("#confirm-dialog");
const remoteRelationEndpoints = new Set([
  "courses",
  "classes",
  "students",
  "trainers",
  "enrollments",
  "lessons",
  "assessments",
]);

function relationRemoteSearch(select) {
  const endpoint = select.dataset.relation;
  if (!remoteRelationEndpoints.has(endpoint)) return null;
  const displayFields = select.dataset.display.split(",").filter(Boolean);
  return async (search) => {
    const payload = await api.request(`/${endpoint}`, {
      query: { search, limit: 100, offset: 0, active_only: true },
    });
    const records = payload.data.filter(
      (record) => !relationUnavailable(record),
    );
    const options = records
      .map((record) => ({
        value: String(record.id),
        label:
          displayFields
            .map((field) => record[field] ?? "")
            .filter(Boolean)
            .join(" ")
            .trim() || "Registo sem designação",
        disabled: false,
      }));
    return {
      options,
      total:
        records.length === payload.data.length
          ? payload.pagination?.total ?? options.length
          : options.length,
    };
  };
}

function initSearchableSelects(root) {
  const selectors = [
    'select[data-relation]:not([data-relation=""])',
    "#trainer-transfer-candidate",
    "#session-class",
    "#session-module",
    "#field-module_id",
    "#session-trainer",
  ];
  for (const selector of selectors) {
    for (const select of root.querySelectorAll(selector)) {
      const remoteSearch = relationRemoteSearch(select);
      if (select.dataset.searchableSelect === "true") {
        select.__searchableSelect.remoteSearch = remoteSearch;
        select.__searchableSelect?.refresh();
      } else {
        select.__searchableSelect = new SearchableSelect(select, {
          remoteSearch,
        });
      }
    }
  }
}

const state = {
  csrfToken: null,
  user: null,
  loginMessage: "",
  loginBlocked: false,
  loginLockDialog: null,
  currentPage: null,
  pageData: [],
  pagination: { limit: 25, offset: 0, total: 0 },
  search: "",
  filter: "",
  loading: false,
    moduleRequestId: 0,
  unreadNotifications: 0,
};

const iconPaths = {
  dashboard:
    '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  courses:
    '<path d="M12 7v14"/><path d="M3 5.5A2.5 2.5 0 0 1 5.5 3H12v18H5.5A2.5 2.5 0 0 0 3 23z"/><path d="M21 5.5A2.5 2.5 0 0 0 18.5 3H12v18h6.5A2.5 2.5 0 0 1 21 23z"/>',
  trainers:
    '<path d="m2 8 10-5 10 5-10 5z"/><path d="M6 10v5c3.5 3 8.5 3 12 0v-5"/><path d="M22 8v6"/>',
  students:
    '<circle cx="12" cy="8" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  classes:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  enrollments:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/>',
  "trainer-assignments":
    '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.72-1.71"/>',
  attendance:
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/><path d="m9 16 2 2 4-4"/>',
  assessments:
    '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5a3 3 0 0 1 6 0"/><path d="m9 13 2 2 4-4"/>',
  results: '<path d="M4 19V5M4 19h17"/><path d="m7 15 4-4 3 2 6-7"/>',
  users:
    '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/><path d="m9 12 2 2 4-4"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/><path d="M12 14v3"/>',
  logout:
    '<path d="M10 17l5-5-5-5"/><path d="M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sidebar:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
  delete:
    '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/>',
  curriculum:
    '<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="7" cy="5" r="1"/><circle cx="7" cy="12" r="1"/><circle cx="7" cy="19" r="1"/>',
};

function iconMarkup(name, className = "") {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] ?? iconPaths.dashboard}</svg>`;
}

const modules = {
  courses: {
    label: "Cursos",
    singular: "curso",
    createLabel: "Novo curso",
    icon: "▤",
    endpoint: "courses",
    searchable: true,
    description: "Organize o catálogo de cursos e formações.",
    columns: [
      ["name", "Nome"],
      ["duration_hours", "Duração (h)"],
      ["description", "Descrição"],
      ["is_active", "Estado"],
    ],
    fields: [
      { name: "name", label: "Nome do curso", required: true, maxLength: 150 },
      {
        name: "duration_hours",
        label: "Duração em horas",
        type: "number",
        step: "0.01",
        min: "0.01",
        nullable: true,
      },
      {
        name: "description",
        label: "Descrição",
        type: "textarea",
        maxLength: 20000,
        full: true,
        nullable: true,
      },
      {
        name: "is_active",
        label: "Estado do curso",
        type: "select",
        options: ["true", "false"],
        optionLabels: { true: "Ativo", false: "Arquivado" },
        updateOnly: true,
      },
    ],
  },
  trainers: {
    label: "Formadores",
    singular: "formador",
    createLabel: "Novo formador",
    icon: "♙",
    endpoint: "trainers",
    searchable: true,
    description: "Mantenha os dados de contacto dos formadores.",
    columns: [
      ["first_name", "Nome"],
      ["last_name", "Apelido"],
      ["email", "Email"],
      ["phone", "Telefone"],
      ["is_active", "Estado"],
    ],
    fields: [
      { name: "first_name", label: "Nome", required: true, maxLength: 100 },
      { name: "last_name", label: "Apelido", required: true, maxLength: 100 },
      {
        name: "email",
        label: "Email",
        type: "email",
        maxLength: 254,
        nullable: true,
      },
      { name: "phone", label: "Telefone", maxLength: 32, nullable: true },
      {
        name: "is_active",
        label: "Estado do formador",
        type: "select",
        options: ["true", "false"],
        optionLabels: { true: "Ativo", false: "Desativado" },
        updateOnly: true,
      },
    ],
  },
  students: {
    label: "Formandos",
    singular: "formando",
    createLabel: "Novo formando",
    icon: "♧",
    endpoint: "students",
    searchable: true,
    description: "Consulte e atualize os registos dos formandos.",
    columns: [
      ["first_name", "Nome"],
      ["last_name", "Apelido"],
      ["email", "Email"],
      ["phone", "Telefone"],
      ["is_active", "Estado"],
    ],
    fields: [
      { name: "first_name", label: "Nome", required: true, maxLength: 100 },
      { name: "last_name", label: "Apelido", required: true, maxLength: 100 },
      {
        name: "email",
        label: "Email",
        type: "email",
        maxLength: 254,
        nullable: true,
      },
      { name: "phone", label: "Telefone", maxLength: 32, nullable: true },
      {
        name: "is_active",
        label: "Estado do formando",
        type: "select",
        options: ["true", "false"],
        optionLabels: { true: "Ativo", false: "Desativado" },
        updateOnly: true,
      },
    ],
  },
  classes: {
    label: "Turmas",
    singular: "turma",
    createLabel: "Nova turma",
    icon: "▦",
    endpoint: "classes",
    searchable: true,
    description: "Acompanhe calendário, capacidade e estado das turmas.",
    columns: [
      ["name", "Turma"],
      ["course_name", "Curso"],
      ["starts_on", "Início"],
      ["ends_on", "Fim"],
      ["capacity", "Capacidade"],
      ["enrolled_count", "Inscritos"],
      ["status", "Estado"],
      ["is_archived", "Arquivo"],
    ],
    fields: [
      {
        name: "course_id",
        label: "Curso",
        type: "relation",
        endpoint: "courses",
        display: ["name"],
        required: true,
      },
      { name: "name", label: "Nome da turma", required: true, maxLength: 150 },
      {
        name: "starts_on",
        label: "Data de início",
        type: "date",
        required: true,
      },
      { name: "ends_on", label: "Data de fim", type: "date", required: true },
      {
        name: "capacity",
        label: "Capacidade",
        type: "number",
        min: "1",
        max: "65535",
        step: "1",
        required: true,
      },
      {
        name: "status",
        label: "Estado",
        type: "select",
        options: ["planned", "active", "completed", "cancelled"],
      },
      { name: "location", label: "Local", maxLength: 200, nullable: true },
      {
        name: "is_archived",
        label: "Arquivo",
        type: "select",
        options: ["false", "true"],
        optionLabels: { false: "Ativa", true: "Arquivada" },
        updateOnly: true,
      },
    ],
    filters: { status: ["planned", "active", "completed", "cancelled"] },
  },
  enrollments: {
    label: "Inscrições",
    singular: "inscrição",
    createLabel: "Nova inscrição",
    icon: "▧",
    endpoint: "enrollments",
    description: "Gira inscrições e consulte o respetivo estado.",
    columns: [
      ["student_name", "Formando"],
      ["class_name", "Turma"],
      ["enrolled_at", "Data"],
      ["status", "Estado"],
    ],
    fields: [
      {
        name: "student_id",
        label: "Formando",
        type: "relation",
        endpoint: "students",
        display: ["first_name", "last_name"],
        required: true,
      },
      {
        name: "class_id",
        label: "Turma",
        type: "relation",
        endpoint: "classes",
        display: ["name", "course_name"],
        required: true,
      },
      {
        name: "status",
        label: "Estado",
        type: "select",
        options: ["pending", "confirmed", "cancelled", "completed", "deserted"],
      },
    ],
    filters: { status: ["pending", "confirmed", "cancelled", "completed", "deserted"] },
  },
  "trainer-assignments": {
    label: "Atribuições",
    singular: "atribuição",
    createLabel: "Nova atribuição",
    icon: "⇄",
    endpoint: "trainer-assignments",
    description: "Associe formadores às respetivas turmas.",
    columns: [
      ["class_name", "Turma"],
      ["trainer_name", "Formador"],
      ["assigned_at", "Atribuído em"],
    ],
    fields: [
      {
        name: "class_id",
        label: "Turma",
        type: "relation",
        endpoint: "classes",
        display: ["name", "course_name"],
        required: true,
      },
      {
        name: "trainer_id",
        label: "Formador",
        type: "relation",
        endpoint: "trainers",
        display: ["first_name", "last_name"],
        required: true,
      },
      {
        name: "assigned_at",
        label: "Data e hora da atribuição",
        type: "datetime-local",
      },
    ],
    composite: true,
  },
  attendance: {
    label: "Presenças",
    singular: "presença",
    createLabel: "Nova presença",
    icon: "✓",
    endpoint: "attendance",
    description:
      "Registe presenças para uma sessão existente e uma inscrição da turma.",
    columns: [
      ["lesson_label", "Sessão"],
      ["enrollment_label", "Inscrição"],
      ["course_name", "Curso"],
      ["class_name", "Turma"],
      ["status", "Estado"],
      ["recorded_at", "Registado em"],
    ],
    fields: [
      {
        name: "class_id",
        label: "Turma",
        type: "relation",
        endpoint: "classes",
        display: ["name", "course_name"],
        required: true,
      },
      {
        name: "lesson_id",
        label: "Sessão existente",
        type: "relation",
        endpoint: "lessons",
        display: ["title", "course_name", "class_name", "starts_at"],
        required: true,
      },
      {
        name: "enrollment_id",
        label: "Inscrição",
        type: "relation",
        endpoint: "enrollments",
        display: ["student_name", "course_name", "class_name", "enrolled_at"],
        required: true,
      },
      {
        name: "status",
        label: "Estado",
        type: "select",
        options: ["present", "absent", "late", "excused"],
        required: true,
      },
    ],
    filters: { status: ["present", "absent", "late", "excused"] },
  },
  assessments: {
    label: "Avaliações",
    singular: "avaliação",
    createLabel: "Nova avaliação",
    icon: "▤",
    endpoint: "assessments",
    searchable: true,
    description: "Defina avaliações por módulo e acompanhe as pautas.",
    columns: [
      ["title", "Avaliação"],
      ["course_name", "Curso"],
      ["class_name", "Turma"],
      ["module_name", "Módulo"],
      ["assessment_type_name", "Tipo"],
      ["max_score", "Nota máxima"],
      ["due_at", "Data"],
    ],
    fields: [
      {
        name: "class_id",
        label: "Turma",
        type: "relation",
        endpoint: "classes",
        display: ["name", "course_name"],
        required: true,
      },
      {
        name: "module_id",
        label: "Módulo do curso",
        type: "relation",
        endpoint: "curriculum",
        display: ["name"],
        required: true,
      },
      {
        name: "assessment_type_id",
        label: "Tipo de avaliação",
        type: "relation",
        endpoint: "academic/assessment-types",
        display: ["name"],
        required: true,
      },
      { name: "title", label: "Título", required: true, maxLength: 180 },
      {
        name: "max_score",
        label: "Nota máxima",
        type: "number",
        min: "0.01",
        max: "99999.99",
        step: "0.01",
        required: true,
      },
      {
        name: "due_at",
        label: "Data da avaliação",
        type: "datetime-local",
        required: true,
      },
      {
        name: "description",
        label: "Descrição",
        type: "textarea",
        maxLength: 20000,
        full: true,
        nullable: true,
      },
    ],
  },
  results: {
    label: "Resultados",
    singular: "resultado",
    createLabel: "Novo resultado",
    icon: "◫",
    endpoint: "results",
    description: "Registe as pontuações por avaliação e inscrição.",
    columns: [
      ["assessment_title", "Avaliação"],
      ["enrollment_label", "Inscrição"],
      ["course_name", "Curso"],
      ["class_name", "Turma"],
      ["score", "Nota"],
      ["status", "Estado"],
      ["recorded_at", "Registado em"],
    ],
    fields: [
      {
        name: "class_id",
        label: "Turma",
        type: "relation",
        endpoint: "classes",
        display: ["name", "course_name"],
        required: true,
      },
      {
        name: "assessment_id",
        label: "Avaliação",
        type: "relation",
        endpoint: "assessments",
        display: ["title", "course_name", "class_name"],
        required: true,
      },
      {
        name: "enrollment_id",
        label: "Inscrição",
        type: "relation",
        endpoint: "enrollments",
        display: ["student_name", "course_name", "class_name", "enrolled_at"],
        required: true,
      },
      {
        name: "score",
        label: "Pontuação",
        type: "number",
        min: "0",
        max: "99999.99",
        step: "0.01",
        required: true,
      },
    ],
  },
  users: {
    label: "Utilizadores",
    singular: "utilizador",
    createLabel: "Novo utilizador",
    icon: "♙",
    endpoint: "users",
    searchable: true,
    description: "Gira contas administrativas, operador e formadores.",
    columns: [
      ["email", "Email"],
      ["role", "Perfil"],
      ["trainer_name", "Formador"],
      ["is_active", "Estado"],
    ],
    fields: [
      {
        name: "email",
        label: "Email",
        type: "email",
        maxLength: 254,
        required: true,
      },
      {
        name: "password",
        label: "Palavra-passe",
        type: "password",
        required: true,
        nullable: true,
      },
      {
        name: "role",
        label: "Perfil",
        type: "select",
        options: ["admin", "institution_staff", "trainer"],
        required: true,
      },
      {
        name: "trainer_id",
        label: "Formador associado",
        type: "relation",
        endpoint: "trainers",
        display: ["first_name", "last_name"],
        nullable: true,
      },
      {
        name: "is_active",
        label: "Estado",
        type: "select",
        options: ["true", "false"],
        required: true,
      },
    ],
  },
};

const navGroups = [
  {
    title: "",
    links: [
      { page: "dashboard", label: "Dashboard" },
      { page: "notifications", label: "Notificações" },
    ],
  },
  {
    title: "Académico",
    links: [
      { page: "courses", label: "Cursos" },
      { page: "classes", label: "Turmas" },
      { page: "enrollments", label: "Inscrições" },
    ],
  },
  {
    title: "Pessoas",
    links: [
      { page: "trainers", label: "Formadores" },
    ],
  },
  {
    title: "Atividade",
    links: [
      { page: "trainer-assignments", label: "Atribuições" },
      { page: "attendance", label: "Presenças" },
      { page: "assessments", label: "Avaliações" },
      { page: "results", label: "Resultados" },
      { page: "conclusion", label: "Conclusão do curso" },
    ],
  },
  {
    title: "Administração",
    links: [
      { page: "users", label: "Utilizadores" },
      { page: "academic-settings", label: "Parâmetros académicos" },
      { page: "financial-settings", label: "Configuração financeira" },
    ],
  },
  {
    title: "Financeiro",
    links: [
      { page: "finance", label: "Gestão financeira" },
    ],
  },
];

const pageTitles = {
  dashboard: "Dashboard",
  ...Object.fromEntries(
    Object.entries(modules).map(([key, value]) => [key, value.label]),
  ),
  notifications: "Notificações",
  conclusion: "Conclusão do curso",
  "academic-settings": "Parâmetros académicos",
  "financial-settings": "Configuração financeira",
  finance: "Gestão financeira",
};

class ApiError extends Error {
  constructor(status, payload) {
    super(payload?.error?.message || "Não foi possível concluir o pedido.");
    this.status = status;
    this.code = payload?.error?.code;
    this.details = payload?.error?.details ?? [];
  }
}

const api = {
  async request(
    path,
    { method = "GET", body, query, _csrfRetried = false } = {},
  ) {
    const url = new URL(`/api${path}`, window.location.origin);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== "")
          url.searchParams.set(key, value);
      }
    }

    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET" && method !== "HEAD" && state.csrfToken) {
      headers["X-CSRF-Token"] = state.csrfToken;
    }

    let response;
    try {
      response = await fetch(url, {
        method,
        credentials: "include",
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error(
        "Não foi possível contactar a API. Verifique a ligação e tente novamente.",
      );
    }

    if (response.status === 401 && !path.startsWith("/auth/")) {
      state.user = null;
      state.csrfToken = null;
      location.hash = "#/login";
      renderLogin("A sessão expirou. Inicie sessão novamente.");
      throw new ApiError(401, {
        error: { message: "A sessão expirou. Inicie sessão novamente." },
      });
    }
    if (response.status === 204) return null;
    const payload = await response.json().catch(() => null);
    if (
      response.status === 403 &&
      payload?.error?.code === "CSRF_TOKEN_INVALID" &&
      !_csrfRetried
    ) {
      const sessionCheck = await fetch("/api/auth/me", {
        credentials: "include",
      });
      if (sessionCheck.status === 401) {
        if (path === "/auth/login") {
          await loadCsrf();
          return this.request(path, {
            method,
            body,
            query,
            _csrfRetried: true,
          });
        }
        state.user = null;
        state.csrfToken = null;
        location.hash = "#/login";
        renderLogin("A sessão expirou. Inicie sessão novamente.");
        throw new ApiError(401, { error: { message: "A sessão expirou." } });
      }
      if (sessionCheck.ok) {
        await loadCsrf();
        return this.request(path, { method, body, query, _csrfRetried: true });
      }
    }
    if (!response.ok) throw new ApiError(response.status, payload);
    return payload;
  },
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast${type === "error" ? " error" : ""}`;
  toast.setAttribute("role", "status");
  toast.textContent = message;
  toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 4200);
}

function loadingMarkup(message = "A carregar dados…") {
  return `<div class="loading-state"><span class="spinner" aria-hidden="true"></span><span>${escapeHtml(message)}</span></div>`;
}

function emptyMarkup(title, message, icon = "＋") {
  return `<div class="empty-state"><span class="empty-icon" aria-hidden="true">${icon}</span><strong>${escapeHtml(title)}</strong><p>${escapeHtml(message)}</p></div>`;
}

function errorMarkup(message) {
  return `<div class="error-state"><span class="empty-icon" aria-hidden="true">!</span><strong>Não foi possível carregar os dados</strong><p>${escapeHtml(message)}</p><button class="button button-quiet" data-action="retry">Tentar novamente</button></div>`;
}

async function loadCsrf() {
  const response = await fetch("/api/auth/csrf", { credentials: "include" });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.csrfToken)
    throw new Error("Não foi possível iniciar uma sessão segura.");
  state.csrfToken = payload.csrfToken;
}

const loginLockEmailKey = "estage.login-lock-email";

function rememberedLoginEmail() {
  try {
    return sessionStorage.getItem(loginLockEmailKey) ?? "";
  } catch {
    return "";
  }
}

function rememberLoginEmail(email) {
  try {
    sessionStorage.setItem(loginLockEmailKey, email);
  } catch {
    // The server remains the source of truth when browser storage is unavailable.
  }
}

function clearRememberedLoginEmail() {
  try {
    sessionStorage.removeItem(loginLockEmailKey);
  } catch {
    // The server remains the source of truth when browser storage is unavailable.
  }
}

function renderLogin(errorMessage = "") {
  state.currentPage = "login";
  state.loginBlocked = false;
  if (errorMessage) state.loginMessage = errorMessage;
  const message = state.loginMessage;
  const savedEmail = rememberedLoginEmail();
  app.innerHTML = `
    <section class="login-screen">
      <aside class="login-story">
        <div class="login-brand">
          <span class="brand-mark" aria-hidden="true">F</span>
          <span class="brand-copy"><strong>Formação</strong><span>Gestão de cursos</span></span>
        </div>
        <div class="login-story-copy">
          <span class="login-story-label">Plataforma de gestão académica</span>
          <h1>Organize a formação.<br><span>Acompanhe cada etapa.</span></h1>
          <p>Um espaço central para gerir cursos, pessoas, turmas e resultados com clareza.</p>
        </div>
        <div class="login-story-footer" aria-label="Áreas da plataforma">
          <span>${iconMarkup("courses")} Cursos e turmas</span>
          <span>${iconMarkup("classes")} Formadores e formandos</span>
          <span>${iconMarkup("assessments")} Presenças e avaliações</span>
        </div>
      </aside>
      <div class="login-main">
        <div class="login-card">
          <div class="login-card-heading">
            <span class="eyebrow">Área administrativa</span>
            <h2>Bem-vindo de volta</h2>
            <p class="login-intro">Inicie sessão para continuar no seu espaço de trabalho.</p>
          </div>
        <div class="login-error${message ? " visible" : ""}" role="alert">${escapeHtml(message)}</div>
        <form id="login-form">
          <div class="field">
            <label for="login-email">Email</label>
            <input id="login-email" name="email" type="email" autocomplete="username" maxlength="254" placeholder="nome@exemplo.com" value="${escapeHtml(savedEmail)}" required>
          </div>
          <div class="field">
            <label for="login-password">Palavra-passe</label>
            <input id="login-password" name="password" type="password" autocomplete="current-password" placeholder="Introduza a palavra-passe" required>
          </div>
          <button class="button button-primary button-block" type="submit">Entrar na plataforma</button>
        </form>
        <p class="login-security">${iconMarkup("lock")} Sessão protegida por autenticação</p>
        </div>
      </div>
    </section>`;

  const form = app.querySelector("#login-form");
  const emailInput = form.querySelector("#login-email");
  form.addEventListener("submit", handleLogin);
  emailInput.addEventListener("blur", () => {
    if (emailInput.validity.valid) void checkLoginLock(emailInput.value);
  });
  if (savedEmail) void checkLoginLock(savedEmail);
}

async function handleLogin(event) {
  event.preventDefault();
  if (state.loginBlocked) return;
  state.loginMessage = "";
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  const error = app.querySelector(".login-error");
  const values = new FormData(form);
  const email = String(values.get("email") ?? "").trim();
  button.disabled = true;
  button.innerHTML =
    '<span class="spinner" aria-hidden="true"></span> A validar…';
  error.classList.remove("visible");
  try {
    rememberLoginEmail(email);
    const payload = await api.request("/auth/login", {
      method: "POST",
      body: { email, password: values.get("password") },
    });
    clearRememberedLoginEmail();
    state.user = payload.user;
    state.csrfToken = payload.csrfToken;
    location.hash = "#/dashboard";
    await renderRoute();
  } catch (requestError) {
    if (requestError.code === "LOGIN_TEMPORARILY_LOCKED") {
      await showLoginLockDialog(email, requestError.details?.[0] ?? {});
      return;
    }
    error.textContent = requestError.message;
    error.classList.add("visible");
    button.disabled = false;
    button.textContent = "Entrar na plataforma";
  } finally {
    form.querySelector("#login-password").value = "";
  }
}

async function checkLoginLock(email) {
  if (!email || state.loginLockDialog || state.loginBlocked) return;
  try {
    const status = await api.request("/auth/login-status", {
      method: "POST",
      body: { email },
    });
    if (status.locked) await showLoginLockDialog(email, status);
    else clearRememberedLoginEmail();
  } catch {
    // Login remains available; only a server response can establish a lock.
  }
}

function loginLockCountdown(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value) => String(value).padStart(2, "0");
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

async function showLoginLockDialog(email, initialStatus) {
  if (state.loginLockDialog) {
    state.loginLockDialog.updateLockStatus(initialStatus);
    return;
  }

  const form = app.querySelector("#login-form");
  if (form) {
    form.querySelectorAll("input, button").forEach((control) => {
      control.disabled = true;
    });
  }
  state.loginBlocked = true;
  rememberLoginEmail(email);

  const dialog = document.createElement("dialog");
  dialog.className = "login-lock-dialog";
  dialog.setAttribute("aria-labelledby", "login-lock-title");
  dialog.setAttribute("aria-describedby", "login-lock-message");
  dialog.innerHTML = `<section class="login-lock-card">
    <span class="eyebrow">Segurança da conta</span>
    <h2 id="login-lock-title" tabindex="-1">Acesso temporariamente bloqueado</h2>
    <p id="login-lock-message">Foram detetadas várias tentativas sem sucesso. Será possível tentar novamente após o fim do bloqueio.</p>
    <div class="login-lock-clock" aria-label="Tempo restante">
      <output id="login-lock-countdown" aria-live="off">15:00</output>
      <span>até poder tentar novamente</span>
    </div>
    <progress id="login-lock-progress" max="100" value="100" aria-label="Tempo restante do bloqueio"></progress>
    <p id="login-lock-status" class="login-lock-status" role="status" aria-live="polite">A aguardar confirmação do servidor.</p>
    <button id="login-lock-retry" class="button button-quiet" type="button" hidden>Verificar novamente</button>
    <button id="login-lock-return" class="button button-primary button-block" type="button" disabled>Voltar ao início de sessão</button>
  </section>`;
  document.body.append(dialog);

  const countdown = dialog.querySelector("#login-lock-countdown");
  const progress = dialog.querySelector("#login-lock-progress");
  const statusMessage = dialog.querySelector("#login-lock-status");
  const retryButton = dialog.querySelector("#login-lock-retry");
  const returnButton = dialog.querySelector("#login-lock-return");
  let timer;
  let retryTimer;
  let checking = false;
  let serverRemaining = 0;
  let duration = 0;
  let startedAt = 0;

  function clearTimers() {
    window.clearInterval(timer);
    window.clearTimeout(retryTimer);
  }

  function updateLockStatus(lockStatus) {
    clearTimers();
    serverRemaining = Math.max(0, Number(lockStatus.remaining_ms) || 0);
    duration = Math.max(serverRemaining, Number(lockStatus.duration_ms) || serverRemaining || 1);
    startedAt = performance.now();
    checking = false;
    retryButton.hidden = true;
    statusMessage.textContent = "A aguardar confirmação do servidor.";
    returnButton.disabled = true;
    const updateDisplay = () => {
      const remaining = Math.max(0, serverRemaining - (performance.now() - startedAt));
      countdown.textContent = loginLockCountdown(remaining);
      const percentage = Math.max(0, Math.min(100, (remaining / duration) * 100));
      progress.value = percentage;
      progress.setAttribute("aria-valuenow", String(Math.round(percentage)));
      if (remaining <= 0) {
        window.clearInterval(timer);
        void confirmUnlock();
      }
    };
    updateDisplay();
    timer = window.setInterval(updateDisplay, 250);
  }

  async function confirmUnlock() {
    if (checking) return;
    checking = true;
    retryButton.disabled = true;
    try {
      const latestStatus = await api.request("/auth/login-status", {
        method: "POST",
        body: { email },
      });
      if (latestStatus.locked) {
        updateLockStatus(latestStatus);
        return;
      }
      clearTimers();
      state.loginBlocked = false;
      clearRememberedLoginEmail();
      countdown.textContent = "00:00";
      progress.value = 0;
      progress.setAttribute("aria-valuenow", "0");
      statusMessage.textContent = "O servidor confirmou o fim do bloqueio. Pode voltar ao início de sessão.";
      retryButton.hidden = true;
      returnButton.disabled = false;
    } catch {
      checking = false;
      retryButton.disabled = false;
      retryButton.hidden = false;
      statusMessage.textContent = "Não foi possível confirmar o desbloqueio. Mantenha esta janela aberta e tente verificar novamente.";
      retryTimer = window.setTimeout(() => void confirmUnlock(), 5000);
    }
  }

  function preventLockedClose(event) {
    event.preventDefault();
  }

  dialog.addEventListener("cancel", preventLockedClose);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog && state.loginBlocked) event.preventDefault();
  });
  retryButton.addEventListener("click", () => {
    window.clearTimeout(retryTimer);
    void confirmUnlock();
  });
  returnButton.addEventListener("click", () => {
    if (returnButton.disabled) return;
    dialog.close();
    dialog.remove();
    state.loginLockDialog = null;
    form?.querySelectorAll("input, button").forEach((control) => {
      control.disabled = false;
    });
    const submitButton = form?.querySelector('button[type="submit"]');
    if (submitButton) submitButton.textContent = "Entrar na plataforma";
    form?.querySelector("#login-email")?.focus();
  });
  dialog.updateLockStatus = updateLockStatus;
  state.loginLockDialog = dialog;
  dialog.showModal();
  dialog.querySelector("#login-lock-title").focus();
  updateLockStatus(initialStatus);
}

function renderShell(activePage, content) {
  const initials = (state.user?.email ?? "A").slice(0, 1).toUpperCase();
  const isMobile = window.matchMedia("(max-width: 800px)").matches;
  const visibleGroups = navGroups
    .map((group) => ({
      ...group,
      links: group.links.filter((link) => {
        if (link.page === "users") return state.user?.role === "admin";
        if (link.page === "academic-settings")
          return state.user?.role === "admin";
        if (link.page === "financial-settings")
          return state.user?.role === "admin";
        if (link.page === "finance")
          return state.user?.role === "institution_staff";
        if (state.user?.role === "institution_staff")
          return link.page !== "users";
        if (state.user?.role === "trainer") {
          return [
            "dashboard",
            "classes",
            "attendance",
            "assessments",
            "results",
            "students",
            "enrollments",
            "notifications",
            "conclusion",
          ].includes(link.page);
        }
        return true;
      }),
    }))
    .filter((group) => group.links.length > 0);
  const nav = visibleGroups
    .map(
      (group) => `
    ${group.title ? `<div class="nav-caption">${escapeHtml(group.title)}</div>` : ""}
    <div class="nav-list">
      ${group.links
        .map((link) => {
          return `<a class="nav-link${activePage === link.page ? " active" : ""}" href="#/${escapeHtml(link.page)}" ${activePage === link.page ? 'aria-current="page"' : ""}>
          ${iconMarkup(link.page, "nav-icon")}<span>${escapeHtml(link.label)}</span>
        </a>`;
        })
        .join("")}
    </div>`,
    )
    .join("");
  const sectionName =
    activePage === "dashboard"
      ? "Visão geral"
      : (pageTitles[activePage] ?? "Administração");

  app.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar" id="sidebar" aria-label="Navegação principal">
        <div class="sidebar-top">
          <div class="sidebar-brand">
            <span class="brand-mark" aria-hidden="true">F</span>
            <span class="brand-copy"><strong>Formação</strong><span>Gestão de cursos</span></span>
          </div>
        </div>
        <nav aria-label="Módulos">${nav}</nav>
        <div class="sidebar-bottom">
          <button class="logout-button" id="logout-button" type="button">${iconMarkup("logout")}<span>Terminar sessão</span></button>
        </div>
      </aside>
      <button class="mobile-overlay" id="mobile-overlay" aria-label="Fechar menu"></button>
      <section class="main-shell">
        <header class="topbar">
          <div class="topbar-left">
            <button class="sidebar-toggle" id="sidebar-toggle" type="button" aria-label="${isMobile ? "Abrir" : "Recolher"} navegação" aria-expanded="${!isMobile}">${iconMarkup("sidebar")}</button>
            <div class="topbar-title">${escapeHtml(sectionName)}</div>
          </div>
          <div class="topbar-actions">
            <a class="notification-link" href="#/notifications" aria-label="Notificações, ${state.unreadNotifications} por ler">
              Notificações${state.unreadNotifications ? `<span class="notification-count">${state.unreadNotifications > 99 ? "99+" : state.unreadNotifications}</span>` : ""}
            </a>
            <div class="user-chip">
              <span class="avatar" aria-hidden="true">${escapeHtml(initials)}</span>
              <span class="user-copy"><strong>${escapeHtml(state.user?.email)}</strong><span>${escapeHtml(statusLabel(state.user?.role))}</span></span>
            </div>
          </div>
        </header>
        <main class="content" id="page-content">${content}</main>
      </section>
    </div>`;

  app.querySelector("#logout-button").addEventListener("click", handleLogout);
  app.querySelector("#sidebar-toggle").addEventListener("click", toggleSidebar);
  app
    .querySelector("#mobile-overlay")
    .addEventListener("click", toggleMobileMenu);
  app
    .querySelectorAll(".nav-link")
    .forEach((link) => link.addEventListener("click", closeMobileMenu));
  loadNotificationCount();
}

async function loadNotificationCount() {
  try {
    const payload = await api.request("/academic/notifications");
    state.unreadNotifications = Number(payload.unread) || 0;
    const link = app.querySelector(".notification-link");
    if (link) {
      link.setAttribute(
        "aria-label",
        `Notificações, ${state.unreadNotifications} por ler`,
      );
      link.innerHTML = `Notificações${state.unreadNotifications ? `<span class="notification-count">${state.unreadNotifications > 99 ? "99+" : state.unreadNotifications}</span>` : ""}`;
    }
  } catch (error) {
    if (error.status !== 401) showToast(error.message, "error");
  }
}

function toggleSidebar() {
  const shell = app.querySelector(".app-shell");
  const button = app.querySelector("#sidebar-toggle");
  if (window.matchMedia("(max-width: 800px)").matches) {
    toggleMobileMenu();
    const expanded =
      app.querySelector("#sidebar")?.classList.contains("open") ?? false;
    button.setAttribute("aria-expanded", String(expanded));
    button.setAttribute(
      "aria-label",
      expanded ? "Fechar navegação" : "Abrir navegação",
    );
    return;
  }
  const collapsed = shell.classList.toggle("sidebar-collapsed");
  button.setAttribute("aria-expanded", String(!collapsed));
  button.setAttribute(
    "aria-label",
    collapsed ? "Expandir navegação" : "Recolher navegação",
  );
}

function toggleMobileMenu() {
  const sidebar = app.querySelector("#sidebar");
  const menu = app.querySelector("#sidebar-toggle");
  const overlay = app.querySelector("#mobile-overlay");
  const open = !sidebar.classList.contains("open");
  sidebar.classList.toggle("open", open);
  overlay.classList.toggle("visible", open);
  menu.setAttribute("aria-expanded", String(open));
  menu.setAttribute("aria-label", `${open ? "Fechar" : "Abrir"} navegação`);
}

function closeMobileMenu() {
  app.querySelector("#sidebar")?.classList.remove("open");
  app.querySelector("#mobile-overlay")?.classList.remove("visible");
  if (window.matchMedia("(max-width: 800px)").matches) {
    app
      .querySelector("#sidebar-toggle")
      ?.setAttribute("aria-expanded", "false");
    app
      .querySelector("#sidebar-toggle")
      ?.setAttribute("aria-label", "Abrir navegação");
  }
}

async function handleLogout() {
  const button = app.querySelector("#logout-button");
  button.disabled = true;
  try {
    await api.request("/auth/logout", { method: "POST" });
  } catch (error) {
    if (error.status !== 401) {
      showToast(error.message, "error");
      button.disabled = false;
      return;
    }
  }
  state.user = null;
  state.csrfToken = null;
  state.loginMessage = "";
  state.pageData = [];
  await loadCsrf().catch(() => {});
  location.hash = "#/login";
  renderLogin();
}

async function renderRoute() {
  const requested = location.hash.replace(/^#\/?/, "") || "dashboard";
  if (requested === "login") {
    if (["admin", "institution_staff", "trainer"].includes(state.user?.role)) {
      location.hash = "#/dashboard";
      return renderRoute();
    }
    renderLogin();
    return;
  }
  if (
    !state.user ||
    !["admin", "institution_staff", "trainer"].includes(state.user.role)
  ) {
    location.hash = "#/login";
    renderLogin();
    return;
  }
  if (state.user.role === "institution_staff" && requested === "users") {
    location.hash = "#/dashboard";
    return renderRoute();
  }
  if (
    (requested === "finance" && state.user.role !== "institution_staff") ||
    (requested === "financial-settings" && state.user.role !== "admin")
  ) {
    location.hash = "#/dashboard";
    return renderRoute();
  }
  // Learners are consulted from their class/enrollment context, never from a
  // standalone people-management area.
  if (requested === "students") {
    location.hash = "#/enrollments";
    return renderRoute();
  }
  if (
    state.user.role === "trainer" &&
    ![
      "dashboard",
      "classes",
      "attendance",
      "assessments",
      "results",
      "enrollments",
      "notifications",
      "conclusion",
    ].includes(requested)
  ) {
    location.hash = "#/dashboard";
    return renderRoute();
  }
  if (requested === "attendance") return renderAttendancePage();
  if (requested === "notifications") return renderNotificationsPage();
  if (requested === "conclusion") return renderConclusionPage();
  if (requested === "academic-settings" && state.user.role === "admin")
    return renderAcademicSettingsPage();
  if (requested === "financial-settings" && state.user.role === "admin")
    return renderFinancialSettingsPage();
  if (requested === "finance" && state.user.role === "institution_staff")
    return renderFinancePage();
  if (requested === "dashboard") return renderDashboard();
  if (modules[requested]) return renderModule(requested);
  location.hash = "#/dashboard";
  return renderDashboard();
}

function dashboardMarkup() {
  const cards = [
    ["courses", "Cursos", "courses", "Catálogo de formações"],
    ["trainers", "Formadores", "trainers", "Profissionais registados"],
    ["students", "Formandos", "students", "Pessoas em formação"],
    ["classes", "Turmas", "classes", "Turmas criadas"],
    [
      "enrollments",
      "Inscrições ativas",
      "enrollments",
      "Inscrições em estado ativo",
    ],
    [
      "ongoingClasses",
      "Turmas em andamento",
      "clock",
      "Turmas com estado ativo",
    ],
  ];
  return `
    <section class="page-heading dashboard-heading">
      <div><h1>Dashboard</h1><p>Uma leitura rápida da atividade e da capacidade da sua organização.</p></div>
      <span class="dashboard-live"><span aria-hidden="true"></span> Dados atualizados</span>
    </section>
    <div id="dashboard-error"></div>
    <section class="stat-grid" id="stat-grid" aria-label="Indicadores">${cards
      .map(
        ([key, label, icon, note]) => `
      <article class="stat-card"><div class="stat-top"><span>${escapeHtml(label)}</span><span class="stat-icon">${iconMarkup(icon)}</span></div><div class="stat-number" data-stat="${key}">—</div><div class="stat-note">${escapeHtml(note)}</div></article>`,
      )
      .join("")}</section>
    <section class="panel distribution-panel">
      <div class="panel-heading"><div><span class="panel-kicker">CAPACIDADE</span><h2>Ocupação das turmas</h2><p>Inscrições atuais comparadas com a capacidade disponível.</p></div><span class="badge badge-active"><span class="status-dot" aria-hidden="true"></span>Em direto</span></div>
      <div id="class-distribution">${loadingMarkup("A carregar distribuição…")}</div>
    </section>`;
}

async function renderDashboard() {
  renderShell("dashboard", dashboardMarkup());
  const content = app.querySelector("#page-content");
  try {
    const [summary, distribution] = await Promise.all([
      api.request("/dashboard/summary"),
      api.request("/dashboard/classes"),
    ]);
    for (const [key, value] of Object.entries(summary)) {
      const target = content.querySelector(`[data-stat="${CSS.escape(key)}"]`);
      if (target) target.textContent = Number(value).toLocaleString("pt-PT");
    }
    const rows = distribution.data ?? [];
    content.querySelector("#class-distribution").innerHTML = rows.length
      ? `<div class="distribution-list">${rows
          .map((row) => {
            const capacity = Number(row.capacity) || 0;
            const enrolled = Number(row.current_enrollments) || 0;
            const percent = capacity
              ? Math.min(100, Math.round((enrolled / capacity) * 100))
              : 0;
            const occupancy = capacity
              ? `${enrolled} de ${capacity} vagas${enrolled >= capacity ? " · Lotada" : ""}`
              : `${enrolled} inscrições · Sem capacidade`;
            return `<div class="distribution-row">
            <div class="distribution-name">${escapeHtml(row.name)}</div>
            <div class="progress-track" role="progressbar" aria-label="Ocupação ${escapeHtml(row.name)}" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><div class="progress-fill${capacity && enrolled >= capacity ? " is-full" : ""}" style="width:${percent}%"></div></div>
            <div class="distribution-count">${escapeHtml(occupancy)}</div>
            <strong class="distribution-percent">${capacity ? `${percent}%` : "—"}</strong>
          </div>`;
          })
          .join("")}</div>`
      : emptyMarkup(
          "Ainda não existem turmas",
          "Quando forem criadas turmas, a distribuição de inscrições aparecerá aqui.",
          "▦",
        );
  } catch (error) {
    if (error.status === 401) return;
    content.querySelector("#dashboard-error").innerHTML = errorMarkup(
      error.message,
    );
    content
      .querySelector("#dashboard-error [data-action=retry]")
      ?.addEventListener("click", renderDashboard);
    content.querySelector("#class-distribution").innerHTML = "";
  }
}

function canCreateModule(page) {
  const role = state.user?.role;
  const operatorManaged = [
    "courses", "classes", "trainers", "students", "enrollments",
    "trainer-assignments", "attendance", "assessments", "results",
  ];
  if (role === "admin") return !operatorManaged.includes(page);
  if (role === "institution_staff") {
    return !["users", "attendance", "results"].includes(page);
  }
  if (role === "trainer") return false;
  return false;
}

function canEditModule(page) {
  const role = state.user?.role;
  const operatorManaged = [
    "courses", "classes", "trainers", "students", "enrollments",
    "trainer-assignments", "attendance", "assessments", "results",
  ];
  if (role === "admin") return !operatorManaged.includes(page);
  if (role === "institution_staff")
    return !["users", "attendance", "results"].includes(page);
  if (role === "trainer") return ["attendance", "results"].includes(page);
  return false;
}

function moduleMarkup(page) {
  const definition = modules[page];
  const filterOptions = definition.filters
    ? Object.entries(definition.filters)
        .map(
          ([name, options]) => `
      <select class="filter-select" id="module-filter" aria-label="Filtrar por estado">
        <option value="">Todos os estados</option>
        ${options.map((option) => `<option value="${escapeHtml(option)}">${escapeHtml(statusLabel(option))}</option>`).join("")}
      </select>`,
        )
        .join("")
    : "";
  return `
    <section class="page-heading module-heading">
      <div><span class="eyebrow">Gestão académica <span aria-hidden="true">/</span> ${escapeHtml(definition.label)}</span><h1>${escapeHtml(definition.label)}</h1><p>${escapeHtml(definition.description)}</p></div>
      <div class="heading-actions">
        ${page === "results" && ["admin", "institution_staff"].includes(state.user?.role) ? '<button class="button button-quiet" id="corrections-button" type="button">Pedidos de correção</button>' : ""}
        ${canCreateModule(page) ? `<button class="button button-primary" id="create-button" type="button"><span aria-hidden="true">＋</span> ${escapeHtml(definition.createLabel)}</button>` : ""}
      </div>
    </section>
    <section class="panel">
      <div class="table-toolbar">
        ${definition.searchable ? `<label class="search-wrap"><span class="sr-only">Pesquisar ${escapeHtml(definition.label.toLowerCase())}</span><input id="module-search" class="search-input" type="search" placeholder="Pesquisar ${escapeHtml(definition.label.toLowerCase())}…" maxlength="100"></label>` : ""}
        ${filterOptions}
        <span class="toolbar-spacer"></span>
        <button class="button button-quiet" id="refresh-button" type="button" aria-label="Atualizar lista">↻ Atualizar</button>
      </div>
      <div id="module-table">${loadingMarkup()}</div>
      <div id="module-pagination"></div>
    </section>`;
}

function statusLabel(status) {
  const labels = {
    planned: "Planeada",
    active: "Ativa",
    completed: "Concluída",
    cancelled: "Cancelada",
    enrolled: "Inscrito",
    pending: "Pendente",
    confirmed: "Confirmada",
    completed: "Concluída",
    deserted: "Desistente",
    scheduled: "Agendada",
    present: "Presente",
    absent: "Ausente",
    suspended: "Suspensa",
    late: "Atrasado",
    excused: "Justificada",
    justified: "Justificada",
    draft: "Rascunho",
    submitted: "Submetida",
    published: "Publicada",
    correction_requested: "Correção pedida",
    written: "Escrito",
    practical: "Prático",
    project: "Projeto",
    oral: "Oral",
    admin: "Administrador",
    institution_staff: "Operador",
    trainer: "Formador",
    true: "Ativa",
    false: "Desativada",
    waiting: "À espera",
    offered: "Oferta provisória",
    accepted: "Aceite",
    rejected: "Rejeitado",
    withdrawn: "Retirado",
  };
  return labels[status] ?? status ?? "—";
}

function badgeMarkup(value) {
  if (value === null || value === undefined || value === "") return "—";
  const className = /^[a-z-]+$/.test(String(value)) ? ` badge-${value}` : "";
  return `<span class="badge${className}">${escapeHtml(statusLabel(value))}</span>`;
}

function displayCell(value, key, lifecycleSupported = true) {
  if (
    ["is_active", "is_archived"].includes(key) &&
    !lifecycleSupported
  )
    return "Não disponível";
  if (key === "status") return badgeMarkup(value);
  if (key === "role" || key === "is_active")
    return escapeHtml(statusLabel(String(value)));
  if (key === "is_archived")
    return escapeHtml(flagEnabled(value) ? "Arquivada" : "Ativa");
  if (value === null || value === undefined || value === "") return "—";
  const rendered =
    typeof value === "string" && value.length > 72
      ? `${value.slice(0, 69)}…`
      : value;
  return escapeHtml(rendered);
}

function flagEnabled(value) {
  return value === true || value === 1 || value === "1";
}

function recordKey(record, definition) {
  return definition.composite
    ? `${record.class_id}/${record.trainer_id}`
    : String(record.id);
}

function renderTable(page) {
  const definition = modules[page];
  const target = app.querySelector("#module-table");
  if (!target) return;
  const rows = state.pageData;
  if (state.loading) {
    target.innerHTML = loadingMarkup();
    app.querySelector("#module-pagination").innerHTML = "";
    return;
  }
  if (!rows.length) {
    target.innerHTML = emptyMarkup(
      state.search || state.filter
        ? "Sem resultados"
        : `Ainda não existem ${definition.label.toLowerCase()}`,
      state.search || state.filter
        ? "Experimente alterar a pesquisa ou remover os filtros."
        : `Crie o primeiro registo de ${definition.singular} para começar.`,
    );
    renderPagination();
    return;
  }

  target.innerHTML = `<div class="table-wrap"><table>
    <thead><tr>${definition.columns.map(([, label]) => `<th scope="col">${escapeHtml(label)}</th>`).join("")}<th scope="col" aria-label="Ações"></th></tr></thead>
    <tbody>${rows
      .map(
        (row) => {
          const lifecycleSupported =
            row.lifecycle_supported === undefined ||
            flagEnabled(row.lifecycle_supported);
          return `<tr data-record="${escapeHtml(recordKey(row, definition))}">
      ${definition.columns.map(([key, label]) => `<td data-label="${escapeHtml(label)}">${key === "name" || key === "title" ? `<span class="cell-primary">${displayCell(row[key], key, lifecycleSupported)}</span>` : displayCell(row[key], key, lifecycleSupported)}</td>`).join("")}
      <td data-label="Ações"><div class="row-actions">
            ${page === "classes" && state.user?.role === "institution_staff" ? `<button class="button button-quiet" data-action="waitlist" type="button">Lista de espera</button>` : ""}
        ${page === "courses" && ["admin", "institution_staff"].includes(state.user?.role) ? `<button class="icon-button" data-action="curriculum" aria-label="Consultar plano curricular de ${escapeHtml(row.name)}" title="Consultar plano curricular">${iconMarkup("curriculum")}</button>` : ""}
        ${page === "assessments" ? `<button class="button button-quiet" data-action="gradebook" type="button">Pauta</button>` : ""}
        ${page === "results" && state.user?.role === "institution_staff" && row.status === "submitted" ? `<button class="button button-quiet" data-action="publish" data-assessment-id="${escapeHtml(row.assessment_id)}" type="button">Publicar</button>` : ""}
        ${page === "results" && state.user?.role === "trainer" && row.status === "published" ? `<button class="button button-quiet" data-action="correction" data-result-id="${escapeHtml(row.id)}" type="button">Pedir correção</button>` : ""}
        ${canEditModule(page) && (page !== "results" || row.status === "draft") ? `<button class="icon-button" data-action="edit" aria-label="Editar ${escapeHtml(definition.singular)}" title="Editar">${iconMarkup("edit")}</button>` : ""}
        ${canEditModule(page) && ["courses", "classes", "trainers", "students"].includes(page) && state.user?.role !== "trainer" && (row.lifecycle_supported === undefined || flagEnabled(row.lifecycle_supported)) && (page === "classes" ? row.is_archived !== undefined : row.is_active !== undefined) ? `<button class="button button-quiet" data-action="toggle-lifecycle" type="button">${page === "courses" ? (flagEnabled(row.is_active) ? "Arquivar" : "Reativar") : page === "classes" ? (flagEnabled(row.is_archived) ? "Desarquivar" : "Arquivar") : flagEnabled(row.is_active) ? "Desativar" : "Reativar"}</button>` : ""}
        ${canEditModule(page) && page !== "users" && state.user?.role !== "trainer" ? `<button class="icon-button danger" data-action="delete" aria-label="Eliminar ${escapeHtml(definition.singular)}" title="Eliminar">${iconMarkup("delete")}</button>` : ""}
      </div></td>
    </tr>`;
        },
      )
      .join("")}</tbody>
  </table></div>`;
  target.querySelectorAll("[data-action=edit]").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest("tr");
      const record = rows.find(
        (item) => recordKey(item, definition) === row.dataset.record,
      );
      openResourceForm(page, record);
    });
  });
  target.querySelectorAll("[data-action=gradebook]").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest("tr");
      const record = rows.find(
        (item) => recordKey(item, definition) === row.dataset.record,
      );
      openGradebook(record.id);
    });
  });
  target.querySelectorAll("[data-action=publish]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (
        !window.confirm("Publicar os resultados submetidos desta avaliação?")
      )
        return;
      button.disabled = true;
      try {
        const result = await api.request(
          `/academic/assessments/${button.dataset.assessmentId}/publish`,
          { method: "POST" },
        );
        showToast(`${result.published} resultados publicados.`);
        await loadModuleData(page);
      } catch (error) {
        showToast(error.message, "error");
        button.disabled = false;
      }
    });
  });
  target.querySelectorAll("[data-action=correction]").forEach((button) => {
    button.addEventListener("click", () =>
      openCorrectionRequest(button.dataset.resultId),
    );
  });
  target.querySelectorAll("[data-action=curriculum]").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest("tr");
      const course = rows.find(
        (item) => recordKey(item, definition) === row.dataset.record,
      );
      openCurriculumView(course);
    });
  });
  target.querySelectorAll("[data-action=waitlist]").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest("tr");
      const classRecord = rows.find(
        (item) => recordKey(item, definition) === row.dataset.record,
      );
      openWaitlistView(classRecord);
    });
  });
  target.querySelectorAll("[data-action=delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      const row = button.closest("tr");
      const record = rows.find(
        (item) => recordKey(item, definition) === row.dataset.record,
      );
      if (page === "trainer-assignments") {
        await openTrainerAssignmentTransfer(page, record);
      } else {
        confirmDelete(page, record);
      }
    });
  });
  target
    .querySelectorAll("[data-action=toggle-lifecycle]")
    .forEach((button) => {
      button.addEventListener("click", async () => {
        const row = button.closest("tr");
        const record = rows.find(
          (item) => recordKey(item, definition) === row.dataset.record,
        );
        const field = page === "classes" ? "is_archived" : "is_active";
        const nextValue = !flagEnabled(record[field]);
        const disabling = page === "classes" ? nextValue : !nextValue;
        const action =
          page === "classes"
            ? disabling
              ? "arquivar"
              : "desarquivar"
            : page === "courses"
              ? disabling
                ? "arquivar"
                : "reativar"
              : disabling
                ? "desativar"
                : "reativar";
        if (
          !window.confirm(
            `Pretende ${action} este registo? O histórico académico será preservado.`,
          )
        )
          return;
        button.disabled = true;
        try {
          await api.request(
            `/${definition.endpoint}/${recordKey(record, definition)}`,
            {
              method: "PATCH",
              body: { [field]: nextValue },
            },
          );
          showToast(
            `Registo ${disabling ? "arquivado/desativado" : "reativado"} com sucesso.`,
          );
          await loadModuleData(page);
        } catch (error) {
          showToast(error.message, "error");
          button.disabled = false;
        }
      });
    });
  renderPagination();
}

function renderPagination() {
  const target = app.querySelector("#module-pagination");
  if (!target) return;
  const { limit, offset, total } = state.pagination;
  const start = total ? offset + 1 : 0;
  const end = Math.min(offset + limit, total);
  target.innerHTML = `<div class="pagination"><span>A mostrar ${start}–${end} de ${total}</span><div class="pagination-actions">
    <button class="button button-quiet" id="page-prev" ${offset <= 0 ? "disabled" : ""}>Anterior</button>
    <button class="button button-quiet" id="page-next" ${offset + limit >= total ? "disabled" : ""}>Seguinte</button>
  </div></div>`;
  target.querySelector("#page-prev").addEventListener("click", () => {
    state.pagination.offset = Math.max(0, offset - limit);
    loadModuleData(state.currentPage);
  });
  target.querySelector("#page-next").addEventListener("click", () => {
    state.pagination.offset = offset + limit;
    loadModuleData(state.currentPage);
  });
}

async function loadModuleData(page) {
  const definition = modules[page];
  if (!definition) return;
  const requestId = ++state.moduleRequestId;
  state.loading = true;
  renderTable(page);
  const query = {
    limit: state.pagination.limit,
    offset: state.pagination.offset,
    search: state.search || undefined,
  };
  if (definition.filters && state.filter) {
    const [filterName] = Object.keys(definition.filters);
    query[filterName] = state.filter;
  }
  try {
    const payload = await api.request(`/${definition.endpoint}`, { query });
    if (requestId !== state.moduleRequestId || state.currentPage !== page)
      return;
    state.pageData = payload.data;
    state.pagination = payload.pagination;
  } catch (error) {
    if (requestId !== state.moduleRequestId || state.currentPage !== page)
      return;
    if (error.status === 401) return;
    state.pageData = [];
    app.querySelector("#module-table").innerHTML = errorMarkup(error.message);
    app
      .querySelector("#module-table [data-action=retry]")
      ?.addEventListener("click", () => loadModuleData(page));
    app.querySelector("#module-pagination").innerHTML = "";
    state.loading = false;
    return;
  }
  state.loading = false;
  renderTable(page);
}

async function renderModule(page) {
  state.currentPage = page;
  state.search = "";
  state.filter = "";
  state.pagination = { limit: 25, offset: 0, total: 0 };
  renderShell(page, moduleMarkup(page));
  const search = app.querySelector("#module-search");
  let searchTimer;
  search?.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.search = search.value.trim();
      state.pagination.offset = 0;
      loadModuleData(page);
    }, 250);
  });
  app.querySelector("#module-filter")?.addEventListener("change", (event) => {
    state.filter = event.target.value;
    state.pagination.offset = 0;
    loadModuleData(page);
  });
  app
    .querySelector("#refresh-button")
    .addEventListener("click", () => loadModuleData(page));
  app
    .querySelector("#create-button")
    ?.addEventListener("click", () => openResourceForm(page));
  app
    .querySelector("#corrections-button")
    ?.addEventListener("click", openCorrectionReview);
  await loadModuleData(page);
}

function workflowHeading(title, description, actions = "") {
  return `<section class="page-heading module-heading">
    <div><span class="eyebrow">Gestão académica</span><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div>
    ${actions}
  </section>`;
}

async function renderAttendancePage() {
  state.currentPage = "attendance";
  renderShell(
    "attendance",
    `${workflowHeading(
      "Presenças",
      "Consulte as sessões, preencha a pauta da turma e acompanhe a assiduidade.",
      state.user.role === "institution_staff"
        ? '<div class="heading-actions"><button class="button button-quiet" id="manage-schedules" type="button">Horários recorrentes</button><button class="button button-primary" id="create-session" type="button">＋ Nova sessão</button></div>'
        : "",
    )}
  <section class="panel workflow-panel">
    <div class="panel-heading"><div><span class="eyebrow">Sessões</span><h2>Sessões das turmas</h2></div><button class="button button-quiet" id="refresh-sessions" type="button">↻ Atualizar</button></div>
    <div id="session-list">${loadingMarkup()}</div>
  </section>
  <section class="panel workflow-panel">
    <div class="panel-heading"><div><span class="eyebrow">Relatório</span><h2>Assiduidade por formando</h2></div></div>
    <form class="workflow-filters" id="attendance-summary-form">
      <label class="field"><span>Formando e turma</span><select name="enrollment_id" required><option value="">A carregar inscrições…</option></select></label>
      <label class="field"><span>De</span><input type="date" name="from"></label>
      <label class="field"><span>Até</span><input type="date" name="to"></label>
      <button class="button button-primary" type="submit">Consultar</button>
    </form>
    <div id="attendance-summary">${emptyMarkup("Selecione uma inscrição", "A percentagem e o número de sessões aparecerão aqui.")}</div>
  </section>`,
  );

  app
    .querySelector("#refresh-sessions")
    .addEventListener("click", loadSessions);
  app
    .querySelector("#create-session")
    ?.addEventListener("click", openSessionForm);
  app
    .querySelector("#manage-schedules")
    ?.addEventListener("click", () => openRecurringSchedules(loadSessions));
  app
    .querySelector("#attendance-summary-form")
    .addEventListener("submit", loadAttendanceSummary);
  loadSessions();
  loadAttendanceEnrollments();

  async function loadSessions() {
    const target = app.querySelector("#session-list");
    target.innerHTML = loadingMarkup();
    try {
      const payload = await api.request("/lessons", {
        query: { limit: 100, offset: 0 },
      });
      if (!payload.data.length) {
        target.innerHTML = emptyMarkup(
          "Ainda não existem sessões",
          "As sessões criadas para as turmas aparecerão aqui.",
        );
        return;
      }
      target.innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>Sessão</th><th>Curso</th><th>Turma</th><th>Formador</th><th>Início</th><th>Estado</th><th>Ações</th></tr></thead>
        <tbody>${payload.data
          .map(
            (lesson) => `<tr>
          <td data-label="Sessão"><span class="cell-primary">${escapeHtml(lesson.title)}</span></td>
          <td data-label="Curso">${escapeHtml(lesson.course_name ?? "—")}</td>
          <td data-label="Turma">${escapeHtml(lesson.class_name ?? "—")}</td>
          <td data-label="Formador">${escapeHtml(lesson.trainer_name ?? "—")}</td>
          <td data-label="Início">${escapeHtml(formatDateTime(lesson.starts_at))}</td>
          <td data-label="Estado">${badgeMarkup(lesson.closed_at ? "completed" : lesson.status)}</td>
          <td data-label="Ações"><div class="row-actions">
            <button class="button button-quiet" data-session-attendance="${escapeHtml(lesson.id)}" type="button">Pauta</button>
            ${
              state.user.role === "institution_staff" &&
              !lesson.closed_at &&
              !["cancelled", "suspended"].includes(lesson.status)
                ? `<button class="button button-quiet" data-session-close="${escapeHtml(lesson.id)}" type="button">Encerrar</button>`
                : ""
            }
          </div></td>
        </tr>`,
          )
          .join("")}</tbody>
      </table></div>`;
      target.querySelectorAll("[data-session-attendance]").forEach((button) => {
        button.addEventListener("click", () =>
          openAttendanceSheet(button.dataset.sessionAttendance, loadSessions),
        );
      });
      target.querySelectorAll("[data-session-close]").forEach((button) => {
        button.addEventListener("click", async () => {
          if (
            !window.confirm(
              "Encerrar esta sessão? Depois do fecho, as presenças não poderão ser alteradas.",
            )
          )
            return;
          button.disabled = true;
          try {
            await api.request(
              `/academic/sessions/${button.dataset.sessionClose}/close`,
              { method: "PATCH" },
            );
            showToast("Sessão encerrada. As presenças ficaram bloqueadas.");
            await loadSessions();
          } catch (error) {
            showToast(error.message, "error");
            button.disabled = false;
          }
        });
      });
    } catch (error) {
      target.innerHTML = errorMarkup(error.message);
      target
        .querySelector("[data-action=retry]")
        ?.addEventListener("click", loadSessions);
    }
  }
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(String(value).replace(" ", "T"));
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString("pt-PT");
}

async function loadAttendanceEnrollments() {
  const select = app.querySelector(
    "#attendance-summary-form select[name=enrollment_id]",
  );
  if (!select) return;
  try {
    const payload = await api.request("/enrollments", {
      query: { limit: 100, offset: 0, status: "confirmed" },
    });
    select.innerHTML = `<option value="">Selecione…</option>${payload.data
      .map(
        (row) =>
          `<option value="${escapeHtml(row.id)}" data-class-id="${escapeHtml(row.class_id)}">${escapeHtml(`${row.student_name} · ${row.class_name}`)}</option>`,
      )
      .join("")}`;
  } catch (error) {
    select.innerHTML =
      '<option value="">Não foi possível carregar inscrições</option>';
    showToast(error.message, "error");
  }
}

async function loadAttendanceSummary(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const select = form.elements.namedItem("enrollment_id");
  const option = select.selectedOptions[0];
  const target = app.querySelector("#attendance-summary");
  if (!option?.value || !option.dataset.classId) {
    target.innerHTML = errorMarkup("Selecione uma inscrição válida.");
    return;
  }
  target.innerHTML = loadingMarkup();
  try {
    const params = new URLSearchParams({
      enrollment_id: option.value,
      class_id: option.dataset.classId,
    });
    for (const name of ["from", "to"]) {
      const value = form.elements.namedItem(name).value;
      if (value) params.set(name, value);
    }
    const summary = await api.request(`/academic/attendance-summary?${params}`);
    target.innerHTML = `<article class="summary-card">
      <div><span class="eyebrow">Assiduidade</span><strong class="summary-percentage">${summary.percentage}%</strong></div>
      <div class="summary-breakdown"><span><strong>${summary.attended}</strong> presenças</span><span><strong>${summary.sessions}</strong> sessões realizadas</span><span><strong>${summary.absent}</strong> ausências</span></div>
      <p>As sessões futuras, canceladas e suspensas não entram no cálculo. ${summary.sessions === 0 ? "Ainda não existem sessões realizadas neste período." : ""}</p>
    </article>`;
  } catch (error) {
    target.innerHTML = errorMarkup(error.message);
  }
}

async function openAttendanceSheet(lessonId, onSaved) {
  let payload;
  try {
    payload = await api.request(`/academic/sessions/${lessonId}/attendance`);
  } catch (error) {
    showToast(error.message, "error");
    return;
  }
  const editable = payload.lesson.can_edit === true;
  const editNotice = payload.lesson.closed_at ||
    ["completed", "cancelled", "suspended"].includes(payload.lesson.status)
    ? "Sessão encerrada ou excluída; pauta apenas para consulta."
    : new Date(String(payload.lesson.ends_at).replace(" ", "T")).getTime() > Date.now()
      ? "A pauta fica disponível para registo após o término da sessão."
      : editable
        ? ""
        : "Perfil sem autorização para alterar esta pauta.";
  const historyMarkup = payload.history.length
    ? `<section class="panel workflow-panel">
        <div class="panel-heading"><div><span class="eyebrow">Rastreabilidade</span><h3>Histórico de correções</h3></div></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Formando</th><th>Estado anterior</th><th>Novo estado</th><th>Responsável</th><th>Data</th><th>Justificação</th></tr></thead>
          <tbody>${payload.history
            .map((item) => `<tr>
              <td>${escapeHtml(item.student)}</td>
              <td>${escapeHtml(statusLabel(item.previous_status))}</td>
              <td>${escapeHtml(statusLabel(item.new_status))}</td>
              <td>${escapeHtml(item.changed_by)}</td>
              <td>${escapeHtml(formatDateTime(item.changed_at))}</td>
              <td>${escapeHtml(item.reason)}</td>
            </tr>`)
            .join("")}</tbody>
        </table></div>
        <p>São apresentadas até 100 correções recentes.</p>
      </section>`
    : "";
  const dialog = document.createElement("dialog");
  dialog.className = "form-dialog";
  dialog.innerHTML = `<form class="form-card" id="attendance-sheet-form">
    <div class="form-header"><div><span class="eyebrow">${escapeHtml(payload.lesson.course_name)} · ${escapeHtml(payload.lesson.class_name)}</span>
      <h2>Pauta de presenças</h2><p>${escapeHtml(payload.lesson.title)} · ${escapeHtml(formatDateTime(payload.lesson.starts_at))}</p></div>
      <button class="close-button" type="button" aria-label="Fechar">×</button></div>
    <div class="form-error" id="attendance-sheet-error" role="alert"></div>
    ${
      payload.students.length
        ? `<div class="attendance-sheet">${payload.students
            .map(
              (student) => `
      <label class="attendance-row"><span>${escapeHtml(student.name)}</span><select name="attendance-${escapeHtml(student.enrollment_id)}" data-enrollment-id="${escapeHtml(student.enrollment_id)}" data-original-status="${escapeHtml(student.status ?? "")}" data-expected-updated-at="${escapeHtml(student.updated_at ?? "")}" ${editable ? "required" : "disabled"}>
        <option value="">${editable ? "Escolha o estado" : "Sem registo"}</option>
        ${["present", "absent", "late", "excused", "justified"]
          .map(
            (status) =>
              `<option value="${status}" ${student.status === status ? "selected" : ""}>${escapeHtml(statusLabel(status))}</option>`,
          )
          .join("")}
      </select></label>`,
            )
            .join("")}</div>`
        : emptyMarkup(
            "Sem inscrições ativas",
            "A turma ainda não tem formandos inscritos.",
          )
    }
    ${editable ? `<label class="field"><span>Justificação da correção (obrigatória ao alterar presenças)</span><textarea name="reason" maxlength="1000" rows="3"></textarea></label>` : ""}
    ${historyMarkup}
    <div class="form-footer"><span>${escapeHtml(editNotice)}</span>
      ${editable ? '<button class="button button-primary" type="submit">Guardar presenças</button>' : ""}
    </div>
  </form>`;
  document.body.append(dialog);
  dialog.showModal();
  initSearchableSelects(dialog);
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.querySelector(".close-button").addEventListener("click", close);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  dialog
    .querySelector("#attendance-sheet-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = event.currentTarget.querySelector('button[type="submit"]');
      const entries = [
        ...event.currentTarget.querySelectorAll("[data-enrollment-id]"),
      ].map((select) => ({
        enrollment_id: select.dataset.enrollmentId,
        status: select.value,
        expected_updated_at: select.dataset.expectedUpdatedAt || null,
      }));
      const reason = event.currentTarget.elements.namedItem("reason")?.value.trim();
      const hasCorrections = [...event.currentTarget.querySelectorAll("[data-enrollment-id]")]
        .some((select) =>
          select.dataset.expectedUpdatedAt &&
          select.dataset.originalStatus !== select.value,
        );
      if (hasCorrections && !reason) {
        const errorTarget = dialog.querySelector("#attendance-sheet-error");
        errorTarget.textContent = "Indique a justificação para alterar presenças já registadas.";
        errorTarget.classList.add("visible");
        return;
      }
      button.disabled = true;
      try {
        const saved = await api.request(
          `/academic/sessions/${lessonId}/attendance`,
          {
            method: "PUT",
            body: { entries, ...(reason ? { reason } : {}) },
          },
        );
        showToast(
          `${saved.saved} presenças guardadas.${saved.corrected ? ` ${saved.corrected} correção(ões) registada(s) no histórico.` : ""}`,
        );
        close();
        await onSaved?.();
      } catch (error) {
        dialog.querySelector("#attendance-sheet-error").textContent =
          error.message;
        dialog
          .querySelector("#attendance-sheet-error")
          .classList.add("visible");
        button.disabled = false;
      }
    });
}

async function openSessionForm() {
  let classes;
  let trainers;
  let rooms;
  try {
    [classes, trainers, rooms] = await Promise.all([
      api.request("/classes", {
        query: { limit: 100, offset: 0, active_only: true },
      }),
      api.request("/trainers", {
        query: { limit: 100, offset: 0, active_only: true },
      }),
      api.request("/academic/rooms"),
    ]);
  } catch (error) {
    showToast(error.message, "error");
    return;
  }
  const dialog = document.createElement("dialog");
  dialog.className = "form-dialog";
  dialog.innerHTML = `<form class="form-card" id="session-form">
    <div class="form-header"><div><span class="eyebrow">Planeamento</span><h2>Nova sessão</h2><p>Associe a sessão a uma turma e a um módulo do curso.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div>
    <div class="form-error" id="session-form-error" role="alert"></div>
    <div class="form-grid">
      <div class="field"><label for="session-class">Turma *</label><select id="session-class" required><option value="">Selecione…</option>${classes.data.map((item) => `<option value="${escapeHtml(item.id)}" data-course-id="${escapeHtml(item.course_id)}">${escapeHtml(`${item.name} · ${item.course_name}`)}</option>`).join("")}</select></div>
      <div class="field"><label for="session-module">Módulo *</label><select id="session-module" required disabled><option value="">Selecione primeiro a turma</option></select></div>
      <div class="field"><label for="session-type">Componente *</label><select id="session-type" required><option value="theory">Teórica</option><option value="practice">Prática</option></select></div>
      <div class="field"><label for="session-trainer">Formador *</label><select id="session-trainer" required><option value="">Selecione…</option>${trainers.data.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(`${item.first_name} ${item.last_name}`)}</option>`).join("")}</select></div>
      <div class="field"><label for="session-room">Sala *</label><select id="session-room" required><option value="">Selecione…</option>${rooms.data.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("")}</select></div>
      <div class="field full-width"><label for="session-title">Título *</label><input id="session-title" maxlength="180" required></div>
      <div class="field"><label for="session-start">Início *</label><input id="session-start" type="datetime-local" required></div>
      <div class="field"><label for="session-end">Fim *</label><input id="session-end" type="datetime-local" required></div>
      <p class="field-hint full-width">A sessão tem de caber num turno: manhã 08:00–12:00, tarde 13:00–17:00 ou noite 18:00–22:00.</p>
    </div>
    <div class="form-footer"><button class="button button-quiet" data-form-cancel type="button">Cancelar</button><button class="button button-primary" type="submit">Criar sessão</button></div>
  </form>`;
  document.body.append(dialog);
  dialog.showModal();
  const form = dialog.querySelector("#session-form");
  const classSelect = form.querySelector("#session-class");
  const moduleSelect = form.querySelector("#session-module");
  const sessionError = form.querySelector("#session-form-error");
  const loadModules = async () => {
    const courseId = classSelect.selectedOptions[0]?.dataset.courseId;
    if (!courseId) {
      moduleSelect.disabled = true;
      moduleSelect.dataset.noModules = "false";
      moduleSelect.innerHTML =
        '<option value="">Selecione primeiro a turma</option>';
      moduleSelect.__searchableSelect?.refresh();
      sessionError.textContent = "";
      sessionError.classList.remove("visible");
      return;
    }
    moduleSelect.disabled = true;
    moduleSelect.dataset.noModules = "false";
    moduleSelect.innerHTML = '<option value="">A carregar módulos…</option>';
    moduleSelect.__searchableSelect?.refresh();
    try {
      const payload = await api.request(`/courses/${courseId}/curriculum`);
      moduleSelect.innerHTML = `<option value="">Selecione…</option>${payload.data
        .map(
          (module) =>
            `<option value="${escapeHtml(module.id)}">${escapeHtml(module.name)}</option>`,
        )
        .join("")}`;
      moduleSelect.__searchableSelect?.refresh();
      moduleSelect.dataset.noModules = String(payload.data.length === 0);
      moduleSelect.disabled = payload.data.length === 0;
      sessionError.textContent = payload.data.length === 0
        ? "Este curso ainda não tem módulos curriculares. Feche este formulário e configure o plano em Cursos antes de criar sessões."
        : "";
      sessionError.classList.toggle("visible", payload.data.length === 0);
    } catch (error) {
      moduleSelect.innerHTML =
        '<option value="">Não foi possível carregar módulos</option>';
      moduleSelect.__searchableSelect?.refresh();
      sessionError.textContent = error.message;
      sessionError.classList.add("visible");
    }
  };
  classSelect.addEventListener("change", loadModules);
  form
    .querySelector(".close-button")
    .addEventListener("click", () => dialog.remove());
  form
    .querySelector("[data-form-cancel]")
    .addEventListener("click", () => dialog.remove());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const start = form.querySelector("#session-start").value;
    const end = form.querySelector("#session-end").value;
    if (!moduleSelect.value) {
      sessionError.textContent = moduleSelect.dataset.noModules === "true"
        ? "Este curso ainda não tem módulos curriculares. Configure o plano em Cursos antes de criar sessões."
        : "Selecione um módulo curricular válido.";
      sessionError.classList.add("visible");
      return;
    }
    sessionError.classList.remove("visible");
    if (new Date(end) <= new Date(start)) {
      form.querySelector("#session-form-error").textContent =
        "A hora de fim deve ser posterior à hora de início.";
      form.querySelector("#session-form-error").classList.add("visible");
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api.request("/lessons", {
        method: "POST",
        body: {
          class_id: classSelect.value,
          module_id: moduleSelect.value,
          session_type: form.querySelector("#session-type").value,
          trainer_id: form.querySelector("#session-trainer").value,
          room_id: form.querySelector("#session-room").value,
          title: form.querySelector("#session-title").value,
          starts_at: start,
          ends_at: end,
        },
      });
      dialog.remove();
      showToast("Sessão criada.");
      const refresh = app.querySelector("#refresh-sessions");
      refresh?.click();
    } catch (error) {
      const box = form.querySelector("#session-form-error");
      box.textContent = apiValidationMessage(error);
      box.classList.add("visible");
      button.disabled = false;
    }
  });
}

const weekdayLabels = ["", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

async function openRecurringSchedules(onChanged) {
  try {
    const payload = await api.request("/academic/schedules");
    const dialog = document.createElement("dialog");
    dialog.className = "form-dialog curriculum-view-dialog";
    const rows = payload.data.map((item) => `<tr>
      <td>${escapeHtml(item.class_name)}</td><td>${escapeHtml(item.module_name)}</td>
      <td>${escapeHtml(item.days.map((day) => weekdayLabels[day]).join(", "))}</td>
      <td>${escapeHtml(`${item.starts_at}–${item.ends_at}`)}</td><td>${escapeHtml(item.room_name)}</td>
      <td>${escapeHtml(item.trainer_name)}</td><td>${Number(item.is_active) ? "Ativo" : "Inativo"}</td>
      <td><div class="row-actions"><button class="button button-quiet" data-edit-schedule="${escapeHtml(item.id)}" type="button">Editar</button>
      ${Number(item.is_active) ? `<button class="button button-quiet" data-generate-schedule="${escapeHtml(item.id)}" type="button">Gerar sessões</button>` : ""}</div></td>
    </tr>`).join("");
    dialog.innerHTML = `<form class="form-card" method="dialog">
      <div class="form-header"><div><span class="eyebrow">Planeamento</span><h2>Horários recorrentes</h2><p>Os horários não criam sessões automaticamente. Indique um período ao gerar sessões.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div>
      <div class="panel-heading"><button class="button button-primary" data-create-schedule type="button">＋ Novo horário</button><button class="button button-quiet" data-create-room type="button">Gerir salas</button></div>
      ${rows ? `<div class="table-wrap"><table><thead><tr><th>Turma</th><th>Módulo</th><th>Dias</th><th>Horas</th><th>Sala</th><th>Formador</th><th>Estado</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyMarkup("Sem horários recorrentes", "Crie um horário para definir dias, horas, sala e formador.")}
      <div class="form-footer"><button class="button button-quiet" data-schedule-close type="button">Fechar</button></div>
    </form>`;
    document.body.append(dialog);
    dialog.showModal();
    const close = () => { dialog.close(); dialog.remove(); };
    dialog.querySelector(".close-button").addEventListener("click", close);
    dialog.querySelector("[data-schedule-close]").addEventListener("click", close);
    dialog.querySelector("[data-create-schedule]").addEventListener("click", () => {
      void openRecurringScheduleForm(null, async () => { close(); await openRecurringSchedules(onChanged); });
    });
    dialog.querySelector("[data-create-room]").addEventListener("click", () => void openRoomManager());
    dialog.querySelectorAll("[data-edit-schedule]").forEach((button) => button.addEventListener("click", () => {
      const schedule = payload.data.find((item) => item.id === button.dataset.editSchedule);
      void openRecurringScheduleForm(schedule, async () => { close(); await openRecurringSchedules(onChanged); });
    }));
    dialog.querySelectorAll("[data-generate-schedule]").forEach((button) => button.addEventListener("click", () => {
      void openScheduleGeneration(button.dataset.generateSchedule, async (result) => {
        showToast(`${result.generated} sessões geradas; ${result.duplicates} já existiam.`);
        close();
        await onChanged?.();
        await openRecurringSchedules(onChanged);
      });
    }));
  } catch (error) { showToast(error.message, "error"); }
}

async function openRoomManager() {
  try {
    const payload = await api.request("/academic/rooms", { query: { include_inactive: true } });
    const dialog = document.createElement("dialog");
    dialog.className = "form-dialog curriculum-view-dialog";
    dialog.innerHTML = `<form class="form-card" method="dialog"><div class="form-header"><div><span class="eyebrow">Configuração</span><h2>Salas</h2><p>As salas existentes são preservadas; as inativas não podem receber novas sessões.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div>
      <div class="form-grid"><label class="field"><span>Nome da sala</span><input name="name" maxlength="200" required></label><button class="button button-primary" data-save-room type="submit">Adicionar sala</button></div>
      <ul class="type-list">${payload.data.map((room) => `<li><span>${escapeHtml(room.name)}</span><span class="badge">${room.is_active ? "Ativa" : "Inativa"}</span><button class="button button-quiet" data-room-toggle="${escapeHtml(room.id)}" data-active="${room.is_active}" type="button">${room.is_active ? "Desativar" : "Reativar"}</button></li>`).join("")}</ul>
      <div class="form-footer"><button class="button button-quiet" data-close type="button">Fechar</button></div></form>`;
    document.body.append(dialog); dialog.showModal();
    const close = () => { dialog.close(); dialog.remove(); };
    dialog.querySelector(".close-button").addEventListener("click", close);
    dialog.querySelector("[data-close]").addEventListener("click", close);
    dialog.querySelector("form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = dialog.querySelector("[data-save-room]"); button.disabled = true;
      try { await api.request("/academic/rooms", { method: "POST", body: { name: event.currentTarget.elements.name.value } }); close(); await openRoomManager(); }
      catch (error) { showToast(error.message, "error"); button.disabled = false; }
    });
    dialog.querySelectorAll("[data-room-toggle]").forEach((button) => button.addEventListener("click", async () => {
      button.disabled = true;
      try { await api.request(`/academic/rooms/${button.dataset.roomToggle}`, { method: "PATCH", body: { is_active: button.dataset.active !== "true" } }); close(); await openRoomManager(); }
      catch (error) { showToast(error.message, "error"); button.disabled = false; }
    }));
  } catch (error) { showToast(error.message, "error"); }
}

async function openRoomCreateDialog(select) {
  const dialog = document.createElement("dialog");
  dialog.className = "form-dialog";
  dialog.innerHTML = `<form class="form-card"><div class="form-header"><div><span class="eyebrow">Nova referência</span><h2>Adicionar sala</h2></div><button class="close-button" type="button" aria-label="Fechar">×</button></div><div class="form-error" role="alert"></div><label class="field"><span>Nome da sala</span><input name="name" maxlength="200" required></label><div class="form-footer"><button class="button button-quiet" data-cancel type="button">Cancelar</button><button class="button button-primary" type="submit">Guardar sala</button></div></form>`;
  document.body.append(dialog); dialog.showModal();
  const close = () => { dialog.close(); dialog.remove(); };
  dialog.querySelector(".close-button").addEventListener("click", close);
  dialog.querySelector("[data-cancel]").addEventListener("click", close);
  dialog.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"]'); button.disabled = true;
    try {
      const room = await api.request("/academic/rooms", { method: "POST", body: { name: event.currentTarget.elements.name.value } });
      select.add(new Option(room.name, String(room.id), true, true));
      select.value = String(room.id); select.__searchableSelect?.refresh(); close();
    } catch (error) { dialog.querySelector(".form-error").textContent = error.message; dialog.querySelector(".form-error").classList.add("visible"); button.disabled = false; }
  });
}

async function openRecurringScheduleForm(schedule, onSaved) {
  try {
    const [classes, rooms] = await Promise.all([
      api.request("/classes", { query: { limit: 100, offset: 0, active_only: true } }),
      api.request("/academic/rooms"),
    ]);
    const dialog = document.createElement("dialog"); dialog.className = "form-dialog";
    const selectedDays = new Set(schedule?.days ?? []);
    const checked = (day) => selectedDays.has(day) ? "checked" : "";
    dialog.innerHTML = `<form class="form-card" id="schedule-form"><div class="form-header"><div><span class="eyebrow">Planeamento recorrente</span><h2>${schedule ? "Editar horário" : "Novo horário"}</h2><p>Os dias seguem a semana ISO: segunda=1 e domingo=7. Não há exclusão automática de feriados ou domingos.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div><div class="form-error" id="schedule-error" role="alert"></div>
      <div class="form-grid"><label class="field"><span>Turma</span><select name="class_id" required><option value="">Selecione…</option>${classes.data.map((item) => `<option value="${escapeHtml(item.id)}" ${String(item.id) === String(schedule?.class_id) ? "selected" : ""}>${escapeHtml(`${item.name} · ${item.course_name}`)}</option>`).join("")}</select></label>
      <label class="field"><span>Módulo</span><select name="module_id" required><option value="">Selecione primeiro a turma</option></select></label>
      <label class="field"><span>Formador atribuído</span><select name="trainer_id" required><option value="">Selecione…</option></select></label>
      <label class="field"><span>Sala</span><div class="inline-field"><select name="room_id" required><option value="">Selecione…</option>${rooms.data.map((room) => `<option value="${escapeHtml(room.id)}" ${String(room.id) === String(schedule?.room_id) ? "selected" : ""}>${escapeHtml(room.name)}</option>`).join("")}</select><button class="button button-quiet" data-add-room type="button">＋</button></div></label>
      <label class="field"><span>Componente</span><select name="session_type"><option value="theory" ${schedule?.session_type === "theory" ? "selected" : ""}>Teórica</option><option value="practice" ${schedule?.session_type === "practice" ? "selected" : ""}>Prática</option></select></label>
      <label class="field"><span>Início</span><input name="starts_at" type="time" required value="${escapeHtml(schedule?.starts_at ?? "08:00")}"></label>
      <label class="field"><span>Fim</span><input name="ends_at" type="time" required value="${escapeHtml(schedule?.ends_at ?? "12:00")}"></label>
      <fieldset class="field full-width"><legend>Dias da semana</legend><div class="weekday-options">${weekdayLabels.slice(1).map((label, index) => `<label><input type="checkbox" name="days" value="${index + 1}" ${checked(index + 1)}>${label}</label>`).join("")}</div></fieldset>
      ${schedule ? `<label class="field"><span>Estado</span><select name="is_active"><option value="true" ${Number(schedule.is_active) ? "selected" : ""}>Ativo</option><option value="false" ${Number(schedule.is_active) ? "" : "selected"}>Inativo</option></select></label>` : ""}
      <p class="field-hint full-width">Turnos: manhã 08:00–12:00, tarde 13:00–17:00, noite 18:00–22:00. A duração é flexível dentro de um turno.</p></div>
      <div class="form-footer"><button class="button button-quiet" data-cancel type="button">Cancelar</button><button class="button button-primary" type="submit">${schedule ? "Guardar horário" : "Criar horário"}</button></div></form>`;
    document.body.append(dialog); dialog.showModal(); initSearchableSelects(dialog);
    const form = dialog.querySelector("#schedule-form");
    const classSelect = form.elements.class_id;
    const moduleSelect = form.elements.module_id;
    const trainerSelect = form.elements.trainer_id;
    const loadClassOptions = async (preserve = false) => {
      const classId = classSelect.value;
      moduleSelect.innerHTML = '<option value="">A carregar módulos…</option>';
      trainerSelect.innerHTML = '<option value="">A carregar formadores…</option>';
      try {
        const [modules, assignments] = await Promise.all([
          api.request(`/academic/classes/${classId}/modules`),
          api.request("/trainer-assignments", { query: { class_id: classId, limit: 100, offset: 0 } }),
        ]);
        moduleSelect.innerHTML = `<option value="">Selecione…</option>${modules.data.map((item) => `<option value="${escapeHtml(item.id)}" ${preserve && String(item.id) === String(schedule?.module_id) ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}`;
        trainerSelect.innerHTML = `<option value="">Selecione…</option>${assignments.data.map((item) => `<option value="${escapeHtml(item.trainer_id)}" ${preserve && String(item.trainer_id) === String(schedule?.trainer_id) ? "selected" : ""}>${escapeHtml(item.trainer_name)}</option>`).join("")}`;
      } catch (error) { moduleSelect.innerHTML = '<option value="">Falha ao carregar</option>'; trainerSelect.innerHTML = '<option value="">Falha ao carregar</option>'; }
      moduleSelect.__searchableSelect?.refresh(); trainerSelect.__searchableSelect?.refresh();
    };
    classSelect.addEventListener("change", () => void loadClassOptions(false));
    if (classSelect.value) await loadClassOptions(true);
    form.querySelector("[data-add-room]").addEventListener("click", () => void openRoomCreateDialog(form.elements.room_id));
    const close = () => { dialog.close(); dialog.remove(); };
    dialog.querySelector(".close-button").addEventListener("click", close);
    dialog.querySelector("[data-cancel]").addEventListener("click", close);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const days = [...form.querySelectorAll('input[name="days"]:checked')].map((control) => Number(control.value));
      const body = { class_id: classSelect.value, module_id: moduleSelect.value, trainer_id: trainerSelect.value, room_id: form.elements.room_id.value, session_type: form.elements.session_type.value, starts_at: form.elements.starts_at.value, ends_at: form.elements.ends_at.value, days };
      if (schedule) body.is_active = form.elements.is_active.value === "true";
      const submit = form.querySelector('button[type="submit"]'); submit.disabled = true;
      try { await api.request(`/academic/schedules${schedule ? `/${schedule.id}` : ""}`, { method: schedule ? "PATCH" : "POST", body }); close(); showToast("Horário guardado."); await onSaved?.(); }
      catch (error) { const box = form.querySelector("#schedule-error"); box.textContent = error.message; box.classList.add("visible"); submit.disabled = false; }
    });
  } catch (error) { showToast(error.message, "error"); }
}

async function openScheduleGeneration(scheduleId, onGenerated) {
  const dialog = document.createElement("dialog"); dialog.className = "form-dialog";
  dialog.innerHTML = `<form class="form-card"><div class="form-header"><div><span class="eyebrow">Período explícito</span><h2>Gerar sessões</h2><p>Só serão criadas sessões nos dias configurados e dentro das datas da turma.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div><div class="form-error" role="alert"></div><div class="form-grid"><label class="field"><span>Data inicial</span><input name="from" type="date" required></label><label class="field"><span>Data final</span><input name="to" type="date" required></label></div><div class="form-footer"><button class="button button-quiet" data-cancel type="button">Cancelar</button><button class="button button-primary" type="submit">Gerar período</button></div></form>`;
  document.body.append(dialog); dialog.showModal();
  const close = () => { dialog.close(); dialog.remove(); };
  dialog.querySelector(".close-button").addEventListener("click", close);
  dialog.querySelector("[data-cancel]").addEventListener("click", close);
  dialog.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault(); const form = event.currentTarget; const submit = form.querySelector('button[type="submit"]'); submit.disabled = true;
    try { const result = await api.request(`/academic/schedules/${scheduleId}/generate`, { method: "POST", body: { from: form.elements.from.value, to: form.elements.to.value } }); close(); await onGenerated(result); }
    catch (error) { const box = form.querySelector(".form-error"); box.textContent = error.message; box.classList.add("visible"); submit.disabled = false; }
  });
}

async function renderNotificationsPage() {
  state.currentPage = "notifications";
  renderShell(
    "notifications",
    `${workflowHeading("Notificações", "Mensagens internas sobre as atividades académicas.")}<section class="panel workflow-panel" id="notifications-list">${loadingMarkup()}</section>`,
  );
  const target = app.querySelector("#notifications-list");
  try {
    const payload = await api.request("/academic/notifications");
    state.unreadNotifications = Number(payload.unread) || 0;
    target.innerHTML = payload.data.length
      ? `<div class="notification-list">${payload.data
          .map(
            (notice) => `
      <article class="notification-item${notice.is_read ? "" : " unread"}">
        <div><span class="eyebrow">${escapeHtml(formatDateTime(notice.created_at))}</span><h2>${escapeHtml(notice.title)}</h2><p>${escapeHtml(notice.message)}</p>
          ${notice.link ? `<a href="${escapeHtml(notice.link)}">Abrir área relacionada</a>` : ""}
        </div>
        ${notice.is_read ? '<span class="badge">Lida</span>' : `<button class="button button-quiet" data-notification-read="${escapeHtml(notice.id)}" type="button">Marcar como lida</button>`}
      </article>`,
          )
          .join("")}</div>`
      : emptyMarkup(
          "Sem notificações",
          "As mensagens internas aparecerão aqui.",
        );
    target.querySelectorAll("[data-notification-read]").forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          await api.request(
            `/academic/notifications/${button.dataset.notificationRead}/read`,
            { method: "PATCH" },
          );
          showToast("Notificação marcada como lida.");
          await renderNotificationsPage();
        } catch (error) {
          showToast(error.message, "error");
          button.disabled = false;
        }
      });
    });
    loadNotificationCount();
  } catch (error) {
    target.innerHTML = errorMarkup(error.message);
  }
}

async function renderConclusionPage() {
  state.currentPage = "conclusion";
  renderShell(
    "conclusion",
    `${workflowHeading("Conclusão do curso", "Verifique horas e resultados por módulo. A conclusão só é possível com evidência completa.")}<section class="panel workflow-panel">
    <form id="conclusion-select-form" class="workflow-filters">
      <label class="field"><span>Formando e turma</span><select name="enrollment_id" required><option value="">A carregar inscrições…</option></select></label>
      <button class="button button-primary" type="submit">Verificar requisitos</button>
    </form>
    <div id="conclusion-report">${emptyMarkup("Selecione uma inscrição", "Os requisitos teóricos, práticos e de avaliação serão apresentados por módulo.")}</div>
  </section>`,
  );
  const form = app.querySelector("#conclusion-select-form");
  const select = form.elements.namedItem("enrollment_id");
  try {
    const payload = await api.request("/enrollments", {
      query: { limit: 100, offset: 0, status: "enrolled" },
    });
    select.innerHTML = `<option value="">Selecione…</option>${payload.data
      .map(
        (row) =>
          `<option value="${escapeHtml(row.id)}">${escapeHtml(`${row.student_name} · ${row.class_name}`)}</option>`,
      )
      .join("")}`;
  } catch (error) {
    select.innerHTML =
      '<option value="">Não foi possível carregar inscrições</option>';
    showToast(error.message, "error");
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const enrollmentId = select.value;
    const target = app.querySelector("#conclusion-report");
    target.innerHTML = loadingMarkup();
    try {
      const report = await api.request(`/academic/conclusion/${enrollmentId}`);
      renderConclusionReport(target, report);
    } catch (error) {
      target.innerHTML = errorMarkup(error.message);
    }
  });
}

function renderConclusionReport(target, report) {
  const modules = report.modules
    .map(
      (module) => `<article class="requirement-module">
    <h3>${escapeHtml(module.name)}</h3>
    <ul class="requirement-list">
      <li>${module.theory_hours_met ? "✓" : "○"} Teóricas: ${module.completed_theory_hours} / ${module.planned_theory_hours} h</li>
      <li>${module.practice_hours_met ? "✓" : "○"} Práticas: ${module.completed_practice_hours} / ${module.planned_practice_hours} h</li>
      <li>${module.assessments_met ? "✓" : "○"} Notas mínimas (≥ ${report.minimum_score}) em todas as avaliações publicadas</li>
    </ul>
    ${
      module.assessments.length
        ? `<ul class="assessment-checks">${module.assessments
            .map(
              (assessment) =>
                `<li>${escapeHtml(assessment.title)} · ${assessment.score === null ? "sem resultado publicado" : `${assessment.score} valores`} ${badgeMarkup(assessment.status)}</li>`,
            )
            .join("")}</ul>`
        : '<p class="muted">Sem avaliações associadas ao módulo.</p>'
    }
  </article>`,
    )
    .join("");
  const canConclude =
    state.user.role === "institution_staff" &&
    report.eligible &&
    report.status !== "concluded";
  target.innerHTML = `<div class="conclusion-report">
    <div class="summary-card"><span class="eyebrow">${escapeHtml(report.student_name)} · ${escapeHtml(report.class_name)}</span>
      <h2>${report.status === "concluded" ? "Curso concluído" : report.eligible ? "Requisitos cumpridos" : "Requisitos pendentes"}</h2>
      <p>${report.eligible ? "Os dados registados comprovam os requisitos de todos os módulos." : "O curso não será declarado concluído enquanto algum requisito ou dado estiver em falta."}</p>
    </div>
    ${modules || emptyMarkup("Sem plano curricular", "Não existem módulos para confirmar a conclusão.")}
    ${canConclude ? '<button class="button button-primary" id="confirm-conclusion" type="button">Confirmar conclusão</button>' : ""}
    ${report.status === "concluded" ? `<p class="success-note">Conclusão registada em ${escapeHtml(formatDateTime(report.concluded_at))}.</p>` : ""}
  </div>`;
  target
    .querySelector("#confirm-conclusion")
    ?.addEventListener("click", async (event) => {
      event.currentTarget.disabled = true;
      try {
        const result = await api.request(
          `/academic/conclusion/${report.enrollment_id}`,
          { method: "POST" },
        );
        showToast("Conclusão do curso registada.");
        renderConclusionReport(target, result);
      } catch (error) {
        showToast(error.message, "error");
        event.currentTarget.disabled = false;
      }
    });
}

async function renderAcademicSettingsPage() {
  state.currentPage = "academic-settings";
  renderShell(
    "academic-settings",
    `${workflowHeading("Parâmetros académicos", "Configure a escala de notas, a nota mínima e os tipos de avaliação.")}<section class="panel workflow-panel" id="academic-settings-panel">${loadingMarkup()}</section>`,
  );
  const target = app.querySelector("#academic-settings-panel");
  try {
    const [settings, types] = await Promise.all([
      api.request("/academic/settings"),
      api.request("/academic/assessment-types"),
    ]);
    target.innerHTML = `<form class="settings-form" id="academic-settings-form">
      <div class="form-grid">
        <label class="field"><span>Nota máxima da escala</span><input name="maximumScore" type="number" min="0.01" step="0.01" required value="${escapeHtml(settings.default_assessment_max_score)}"></label>
        <label class="field"><span>Nota mínima para aprovação</span><input name="passingScore" type="number" min="0" step="0.01" required value="${escapeHtml(settings.passing_score)}"></label>
        <button class="button button-primary" type="submit">Guardar parâmetros</button>
      </div>
    </form>
    <div class="assessment-types"><div class="panel-heading"><div><span class="eyebrow">Configuração</span><h2>Tipos de avaliação</h2></div></div>
      <form class="type-create-form" id="assessment-type-form"><label class="field"><span>Novo tipo</span><input name="name" maxlength="100" required></label><button class="button button-quiet" type="submit">Adicionar tipo</button></form>
      <ul class="type-list">${types.data.map((type) => `<li><span>${escapeHtml(type.name)}</span>${type.is_active ? '<span class="badge">Ativo</span>' : '<span class="badge">Inativo</span>'}<button class="button button-quiet" data-toggle-type="${escapeHtml(type.id)}" data-active="${type.is_active ? "true" : "false"}" type="button">${type.is_active ? "Desativar" : "Ativar"}</button></li>`).join("")}</ul>
    </div>`;
    target
      .querySelector("#academic-settings-form")
      .addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
          await api.request("/academic/settings", {
            method: "PATCH",
            body: {
              maximumScore: Number(
                form.elements.namedItem("maximumScore").value,
              ),
              passingScore: Number(
                form.elements.namedItem("passingScore").value,
              ),
            },
          });
          showToast("Parâmetros académicos guardados.");
        } catch (error) {
          showToast(error.message, "error");
        } finally {
          button.disabled = false;
        }
      });
    target
      .querySelector("#assessment-type-form")
      .addEventListener("submit", async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
          await api.request("/academic/assessment-types", {
            method: "POST",
            body: { name: form.elements.namedItem("name").value },
          });
          showToast("Tipo de avaliação adicionado.");
          await renderAcademicSettingsPage();
        } catch (error) {
          showToast(error.message, "error");
          button.disabled = false;
        }
      });
    target.querySelectorAll("[data-toggle-type]").forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          await api.request(
            `/academic/assessment-types/${button.dataset.toggleType}`,
            {
              method: "PATCH",
              body: { is_active: button.dataset.active !== "true" },
            },
          );
          showToast("Tipo de avaliação atualizado.");
          await renderAcademicSettingsPage();
        } catch (error) {
          showToast(error.message, "error");
          button.disabled = false;
        }
      });
    });
  } catch (error) {
    target.innerHTML = errorMarkup(error.message);
  }
}

function formatFinanceAmount(value) {
  const amount = Number(value);
  return `${amount.toLocaleString("pt-AO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} Kz`;
}

function financeReportQuery() {
  const form = app.querySelector("#finance-report-filters");
  if (!form) return {};
  return Object.fromEntries(
    ["course_id", "class_id", "enrollment_id", "from", "to"]
      .map((key) => [key, form.elements.namedItem(key).value])
      .filter(([, value]) => value),
  );
}

function financeExportUrl(extension) {
  const query = new URLSearchParams(financeReportQuery());
  const suffix = query.size ? `?${query}` : "";
  return `/api/finance/reports.${extension}${suffix}`;
}

async function loadFinanceReport() {
  const target = app.querySelector("#finance-report-content");
  if (!target) return;
  app.querySelector("#finance-export-pdf").href = financeExportUrl("pdf");
  app.querySelector("#finance-export-xlsx").href = financeExportUrl("xlsx");
  target.innerHTML = loadingMarkup();
  try {
    const report = await api.request("/finance/reports", {
      query: financeReportQuery(),
    });
    target.innerHTML = `<div class="finance-summary-grid">
      <article><span>Total previsto</span><strong>${formatFinanceAmount(report.summary.total_planned)}</strong></article>
      <article><span>Total recebido</span><strong>${formatFinanceAmount(report.summary.total_received)}</strong></article>
      <article><span>Saldo em dívida</span><strong>${formatFinanceAmount(report.summary.balance)}</strong></article>
      <article><span>Recebido no período</span><strong>${formatFinanceAmount(report.summary.received_in_period)}</strong></article>
    </div>
    <div class="table-wrap"><table><thead><tr>
      <th>Formando / inscrição</th><th>Curso</th><th>Turma</th><th>Prestações</th>
      <th>Previsto</th><th>Recebido</th><th>Em dívida</th><th>Situação</th><th></th>
    </tr></thead><tbody>${report.data.map((row) => `<tr>
      <td>${escapeHtml(row.student_name)}<small class="finance-subline">Inscrição ${escapeHtml(row.enrollment_id)}${row.is_migration_backfill ? " · plano legado sem preço histórico" : ""}</small></td>
      <td>${escapeHtml(row.course_name)}</td><td>${escapeHtml(row.class_name)}</td>
      <td>${row.settled_installments} liquidadas · ${row.partial_installments} parciais · ${row.pending_installments} pendentes</td>
      <td>${formatFinanceAmount(row.total_planned)}</td><td>${formatFinanceAmount(row.total_received)}</td>
      <td>${formatFinanceAmount(row.balance)}</td><td>${escapeHtml(row.enrollment_status)}</td>
      <td><button class="button button-quiet" type="button" data-finance-enrollment="${escapeHtml(row.enrollment_id)}">Detalhes</button></td>
    </tr>`).join("") || '<tr><td colspan="9">Sem inscrições financeiras para os filtros selecionados.</td></tr>'}</tbody></table></div>
    <p class="finance-note">Não existem datas de vencimento configuradas; as prestações não são classificadas como vencidas.</p>`;
    target.querySelectorAll("[data-finance-enrollment]").forEach((button) => {
      button.addEventListener("click", () => openEnrollmentFinance(button.dataset.financeEnrollment));
    });
  } catch (error) {
    target.innerHTML = errorMarkup(error.message);
    target.querySelector("[data-action=retry]")?.addEventListener("click", loadFinanceReport);
  }
}

async function loadFinanceClasses() {
  const target = app.querySelector("#finance-class-prices");
  if (!target) return;
  target.innerHTML = loadingMarkup();
  try {
    const result = await api.request("/finance/classes");
    target.innerHTML = `<div class="table-wrap"><table><thead><tr>
      <th>Curso</th><th>Turma</th><th>Período</th><th>Preço aplicável (Kz)</th><th>Alterar preço</th>
    </tr></thead><tbody>${result.data.map((row) => `<tr>
      <td>${escapeHtml(row.course_name)}</td><td>${escapeHtml(row.name)}</td>
      <td>${escapeHtml(row.starts_on)} – ${escapeHtml(row.ends_on)}</td>
      <td>${formatFinanceAmount(row.price)}</td><td><form class="finance-price-form" data-class-price="${escapeHtml(row.id)}">
        <label class="sr-only" for="finance-price-${escapeHtml(row.id)}">Novo preço de ${escapeHtml(row.name)}</label>
        <input id="finance-price-${escapeHtml(row.id)}" name="price" type="number" min="0" step="0.01" required value="${escapeHtml(row.price)}">
        <input name="reason" type="text" minlength="3" maxlength="1000" required placeholder="Motivo da alteração" aria-label="Motivo da alteração do preço">
        <button class="button button-quiet" type="submit">Guardar</button>
      </form></td>
    </tr>`).join("") || '<tr><td colspan="5">Ainda não existem turmas.</td></tr>'}</tbody></table></div>`;
    target.querySelectorAll("[data-class-price]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const submit = form.querySelector('button[type="submit"]');
        submit.disabled = true;
        try {
          await api.request(`/finance/classes/${form.dataset.classPrice}/price`, {
            method: "PATCH",
            body: {
              price: form.elements.namedItem("price").value,
              reason: form.elements.namedItem("reason").value,
            },
          });
          showToast("Preço da turma atualizado; os planos existentes foram preservados.");
          await loadFinanceClasses();
        } catch (error) {
          showToast(error.message, "error");
          submit.disabled = false;
        }
      });
    });
  } catch (error) {
    target.innerHTML = errorMarkup(error.message);
  }
}

async function loadHistoricalFinancePlans() {
  const target = app.querySelector("#finance-historical-plans");
  if (!target) return;
  target.innerHTML = loadingMarkup();
  try {
    const result = await api.request("/finance/historical-plans");
    target.innerHTML = result.data.map((item) => {
      const stateLabel = item.status === "regularized"
        ? "Regularizado"
        : item.status === "blocked_existing_activity"
          ? "Bloqueado: existem pagamentos ou recibos"
          : "Pendente";
      const regularization = item.regularization
        ? `<p>Valor confirmado: <strong>${formatFinanceAmount(item.regularization.confirmed_amount)}</strong> · confirmado por ${escapeHtml(item.regularization.authorized_by)} em ${escapeHtml(formatDateTime(item.regularization.applied_at))}</p>
          <p>Origem: ${escapeHtml(item.regularization.information_source)}</p>
          <p>Motivo: ${escapeHtml(item.regularization.reason)}</p>`
        : "";
      const action = item.status !== "pending"
        ? ""
        : item.can_regularize
          ? `<form class="finance-regularization-form" data-regularize-backfill="${escapeHtml(item.enrollment_id)}">
              <p>O valor abaixo será tratado como valor total confirmado e formará um plano de uma prestação, sem acréscimo. Não são criadas datas de vencimento.</p>
              <label class="field"><span>Valor confirmado pela instituição (Kz)</span><input name="confirmed_amount" type="number" min="0" step="0.01" required></label>
              <label class="field"><span>Origem da informação de confirmação</span><input name="information_source" minlength="3" maxlength="1000" required></label>
              <label class="field"><span>Motivo</span><input name="reason" minlength="3" maxlength="1000" required></label>
              <button class="button button-primary" type="submit">Rever e confirmar regularização</button>
            </form>`
          : '<p class="finance-note">Operação bloqueada: esta conta não tem a concessão explícita da permissão `financial.backfill.regularize`. A instituição ainda tem de definir quem pode concedê-la.</p>';
      const blocked = item.status === "blocked_existing_activity"
        ? '<p class="finance-note">O plano tem pagamentos ou recibos associados. O histórico não foi removido nem transferido; regularização bloqueada até existir um procedimento institucional para essa atividade.</p>'
        : "";
      return `<article class="finance-backfill-card" data-backfill-status="${escapeHtml(item.status)}">
        <div class="finance-backfill-heading"><div><strong>${escapeHtml(item.student_name)}</strong><span>Inscrição ${escapeHtml(item.enrollment_id)} · ${escapeHtml(item.course_name)} · ${escapeHtml(item.class_name)}</span></div><b>${stateLabel}</b></div>
        <p class="finance-note">${escapeHtml(item.placeholder)}</p>
        ${blocked}${regularization}${action}
        <button class="button button-quiet" type="button" data-finance-enrollment="${escapeHtml(item.enrollment_id)}">Consultar plano e histórico</button>
      </article>`;
    }).join("") || '<p>Não existem planos históricos pendentes de regularização.</p>';
    target.querySelectorAll("[data-finance-enrollment]").forEach((button) => {
      button.addEventListener("click", () => openEnrollmentFinance(button.dataset.financeEnrollment));
    });
    target.querySelectorAll("[data-regularize-backfill]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const confirmedAmount = form.elements.namedItem("confirmed_amount").value;
        const informationSource = form.elements.namedItem("information_source").value;
        const reason = form.elements.namedItem("reason").value;
        if (!window.confirm(
          `Confirma a regularização da inscrição ${form.dataset.regularizeBackfill} com valor total ${formatFinanceAmount(confirmedAmount)}, uma prestação e sem acréscimo? O plano placeholder será preservado no histórico.`,
        )) return;
        const submit = form.querySelector('button[type="submit"]');
        submit.disabled = true;
        try {
          await api.request(
            `/finance/historical-plans/${form.dataset.regularizeBackfill}/regularization`,
            {
              method: "POST",
              body: {
                confirmed_amount: confirmedAmount,
                information_source: informationSource,
                reason,
              },
            },
          );
          showToast("Plano histórico regularizado; o placeholder e os valores anteriores foram preservados no histórico.");
          await Promise.all([loadHistoricalFinancePlans(), loadFinanceReport()]);
        } catch (error) {
          showToast(error.message, "error");
          submit.disabled = false;
        }
      });
    });
  } catch (error) {
    target.innerHTML = errorMarkup(error.message);
    target.querySelector("[data-action=retry]")?.addEventListener("click", loadHistoricalFinancePlans);
  }
}

async function renderFinancePage() {
  state.currentPage = "finance";
  renderShell(
    "finance",
    `${workflowHeading(
      "Gestão financeira",
      "Consulte planos por inscrição, registe pagamentos com distribuição explícita e acompanhe o histórico.",
      '<div class="heading-actions"><a class="button button-quiet" id="finance-export-pdf" href="/api/finance/reports.pdf">Exportar PDF</a><a class="button button-quiet" id="finance-export-xlsx" href="/api/finance/reports.xlsx">Exportar XLSX</a></div>',
    )}
    <section class="panel workflow-panel">
      <div class="panel-heading"><div><span class="eyebrow">Consulta</span><h2>Saldos por inscrição</h2></div><button class="button button-quiet" id="finance-refresh" type="button">↻ Atualizar</button></div>
      <form class="finance-filters" id="finance-report-filters">
        <label class="field"><span>Curso</span><select name="course_id"><option value="">Todos</option></select></label>
        <label class="field"><span>Turma</span><select name="class_id"><option value="">Todas</option></select></label>
        <label class="field"><span>Inscrição</span><input name="enrollment_id" inputmode="numeric" pattern="[1-9][0-9]*"></label>
        <label class="field"><span>Pagamento desde</span><input name="from" type="date"></label>
        <label class="field"><span>Pagamento até</span><input name="to" type="date"></label>
        <button class="button button-primary" type="submit">Aplicar filtros</button>
      </form>
      <div id="finance-report-content">${loadingMarkup()}</div>
    </section>
    <section class="panel workflow-panel">
      <div class="panel-heading"><div><span class="eyebrow">Dados históricos</span><h2>Planos históricos de backfill</h2><p>Placeholders não são considerados dívida nem prova de pagamento. Planos com pagamentos ou recibos ficam bloqueados para análise institucional.</p></div></div>
      <div id="finance-historical-plans">${loadingMarkup()}</div>
    </section>
    <section class="panel workflow-panel">
      <div class="panel-heading"><div><span class="eyebrow">Preços</span><h2>Preços por turma</h2><p>Uma alteração afeta apenas novas inscrições.</p></div></div>
      <div id="finance-class-prices">${loadingMarkup()}</div>
    </section>`,
  );
  const form = app.querySelector("#finance-report-filters");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    await loadFinanceReport();
  });
  app.querySelector("#finance-refresh").addEventListener("click", async () => {
    await Promise.all([loadFinanceReport(), loadFinanceClasses(), loadHistoricalFinancePlans()]);
  });
  const [classes] = await Promise.all([
    api.request("/finance/classes"),
    loadFinanceClasses(),
    loadHistoricalFinancePlans(),
  ]);
  const courses = new Map(classes.data.map((row) => [row.course_id, row.course_name]));
  for (const [id, name] of courses) {
    form.elements.namedItem("course_id").add(new Option(name, id));
  }
  for (const row of classes.data) {
    form.elements.namedItem("class_id").add(new Option(`${row.name} · ${row.course_name}`, row.id));
  }
  await loadFinanceReport();
}

async function openEnrollmentFinance(enrollmentId) {
  try {
    const details = await api.request(`/finance/enrollments/${enrollmentId}`);
    const dialog = document.createElement("dialog");
    dialog.className = "finance-dialog";
    const enrollment = details.enrollment;
    const plan = details.plan;
    if (plan.is_unregularized_backfill) {
      dialog.innerHTML = `<div class="finance-dialog-card">
        <div class="panel-heading"><div><span class="eyebrow">Inscrição ${escapeHtml(enrollment.id)}</span>
          <h2>${escapeHtml(enrollment.student_name)}</h2>
          <p>${escapeHtml(enrollment.course_name)} · ${escapeHtml(enrollment.class_name)}</p></div>
          <button class="close-button" type="button" aria-label="Fechar">×</button></div>
        <div class="finance-summary-grid">
          <article><span>Preço histórico</span><strong>Não confirmado</strong></article>
          <article><span>Total do plano</span><strong>Não confirmado</strong></article>
          <article><span>Pagamentos registados</span><strong>${plan.total_received === null ? "Não apurado" : formatFinanceAmount(plan.total_received)}</strong></article>
          <article><span>Saldo em dívida</span><strong>Não apurado</strong></article>
        </div>
        <p class="finance-note">Placeholder técnico de backfill: 0,00 Kz. Este valor não representa preço confirmado nem dívida. Não é possível registar pagamentos, alterar o plano ou inferir o montante em falta antes da confirmação institucional.</p>
        <h3>Registos de pagamento existentes</h3>
        <div class="finance-payment-history">${details.payments.map((payment) => `<article class="finance-history-card">
          <div><strong>${formatFinanceAmount(payment.amount)}</strong><span>${escapeHtml(formatDateTime(payment.paid_at))} · registado por ${escapeHtml(payment.recorded_by)} · ${payment.status === "reversed" ? "Revertido" : "Registado"}</span></div>
          ${payment.receipt ? `<a class="button button-quiet" href="/api/finance/receipts/${escapeHtml(payment.receipt.id)}/pdf" target="_blank" rel="noopener">Recibo ${escapeHtml(payment.receipt.receipt_number)} (PDF)</a>` : ""}
        </article>`).join("") || "<p>Não existem pagamentos registados.</p>"}</div>
        <h3>Recibos existentes</h3>
        <div class="finance-payment-history">${details.receipts.map((receipt) => `<article class="finance-history-card">
          <div><strong>${escapeHtml(receipt.receipt_number)}</strong><span>${formatFinanceAmount(receipt.amount)} · ${escapeHtml(formatDateTime(receipt.paid_at))}</span></div>
          <a class="button button-quiet" href="/api/finance/receipts/${escapeHtml(receipt.id)}/pdf" target="_blank" rel="noopener">Consultar recibo (PDF)</a>
        </article>`).join("") || "<p>Não existem recibos emitidos.</p>"}</div>
        <h3>Histórico de alterações</h3>
        <ol class="finance-audit-list">${details.history.map((entry) => `<li>
          <strong>${escapeHtml(entry.event_type)}</strong><span>${escapeHtml(formatDateTime(entry.created_at))}${entry.actor_user_id ? ` · responsável ${escapeHtml(entry.actor_user_id)}` : " · sistema"}</span>
          ${entry.reason ? `<p>Motivo: ${escapeHtml(entry.reason)}</p>` : ""}
          ${entry.previous_values ? `<pre>${escapeHtml(JSON.stringify(entry.previous_values))}</pre>` : ""}
          ${entry.new_values ? `<pre>${escapeHtml(JSON.stringify(entry.new_values))}</pre>` : ""}
        </li>`).join("") || "<li>Sem alterações registadas.</li>"}</ol>
      </div>`;
      document.body.append(dialog);
      dialog.addEventListener("close", () => dialog.remove(), { once: true });
      dialog.querySelector(".close-button").addEventListener("click", () => dialog.close());
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) dialog.close();
      });
      dialog.showModal();
      return;
    }
    dialog.innerHTML = `<div class="finance-dialog-card">
      <div class="panel-heading"><div><span class="eyebrow">Inscrição ${escapeHtml(enrollment.id)}</span>
        <h2>${escapeHtml(enrollment.student_name)}</h2>
        <p>${escapeHtml(enrollment.course_name)} · ${escapeHtml(enrollment.class_name)}</p></div>
        <button class="close-button" type="button" aria-label="Fechar">×</button></div>
      <div class="finance-summary-grid">
        <article><span>Preço base capturado</span><strong>${formatFinanceAmount(plan.base_price)}</strong></article>
        <article><span>Total do plano</span><strong>${formatFinanceAmount(plan.total_amount)}</strong></article>
        <article><span>Recebido</span><strong>${formatFinanceAmount(plan.total_received)}</strong></article>
        <article><span>Em dívida</span><strong>${formatFinanceAmount(plan.balance)}</strong></article>
      </div>
      <p class="finance-note">Acréscimo capturado: ${escapeHtml(plan.installment_rate_percentage)}% por prestação · limite efetivo: ${plan.effective_installment_limit}. ${escapeHtml(details.allocation_note)}</p>
      ${plan.is_migration_backfill ? '<p class="finance-note">Plano legado criado sem histórico de preços financeiros. O valor importado é 0,00 Kz e não representa um preço histórico confirmado.</p>' : ""}
      ${plan.frozen ? '<p class="finance-note">Plano congelado após confirmação da inscrição.</p>' : `<form class="finance-plan-form" id="finance-plan-form">
        <h3>Ajustar plano antes da confirmação</h3>
        <label class="field"><span>Número de prestações</span><input name="installment_count" type="number" min="1" max="${plan.effective_installment_limit}" value="${plan.installment_count}" required></label>
        <label class="field"><span>Motivo</span><input name="reason" minlength="3" maxlength="1000" required></label>
        <button class="button button-quiet" type="submit">Atualizar plano</button>
      </form>`}
      <h3>Prestações</h3>
      <div class="table-wrap"><table><thead><tr><th>N.º</th><th>Valor</th><th>Pago</th><th>Em dívida</th><th>Estado</th><th>Alocar agora</th></tr></thead>
      <tbody>${plan.installments.map((installment) => `<tr>
        <td>${installment.installment_number}</td><td>${formatFinanceAmount(installment.amount)}</td>
        <td>${formatFinanceAmount(installment.paid_amount)}</td><td>${formatFinanceAmount(installment.balance)}</td>
        <td>${installment.status === "settled" ? "Liquidada" : installment.status === "partially_paid" ? "Parcial" : "Pendente"}</td>
        <td><input class="finance-allocation-input" data-installment-id="${escapeHtml(installment.id)}" data-installment-balance="${escapeHtml(installment.balance)}" type="number" min="0" max="${escapeHtml(installment.balance)}" step="0.01" value="0.00" aria-label="Alocação para prestação ${installment.installment_number}"></td>
      </tr>`).join("")}</tbody></table></div>
      <form id="finance-payment-form" class="finance-payment-form">
        <h3>Registar pagamento</h3>
        <p>Distribua o valor por uma ou mais prestações. O total recebido será a soma das alocações e só será guardado após esta confirmação.</p>
        <label class="field"><span>Total a receber (Kz)</span><input name="amount" type="number" min="0.01" step="0.01" value="0.00" readonly required></label>
        <label class="field"><span>Data do pagamento (opcional)</span><input name="paid_at" type="datetime-local"></label>
        <button class="button button-primary" type="submit">Confirmar pagamento e distribuição</button>
      </form>
      <h3>Pagamentos e reversões</h3>
      <div class="finance-payment-history">${details.payments.map((payment) => `<article class="finance-history-card">
        <div><strong>${formatFinanceAmount(payment.amount)}</strong><span>${escapeHtml(formatDateTime(payment.paid_at))} · ${payment.status === "reversed" ? "Revertido" : "Registado por " + escapeHtml(payment.recorded_by)}</span></div>
        <p>${payment.allocations.map((allocation) => `Prestação ${allocation.installment_number}: ${formatFinanceAmount(allocation.amount)}`).join(" · ")}</p>
        ${payment.reversal ? `<p>Reversão: ${escapeHtml(payment.reversal.reason)} · ${escapeHtml(formatDateTime(payment.reversal.reversed_at))}</p>` : `<form class="finance-reversal-form" data-reverse-payment="${escapeHtml(payment.id)}">
          <label class="field"><span>Motivo da reversão</span><input name="reason" minlength="3" maxlength="1000" required></label>
          <button class="button button-danger" type="submit">Reverter pagamento</button>
        </form>`}
        ${payment.receipt
          ? `<a class="button button-quiet" href="/api/finance/receipts/${escapeHtml(payment.receipt.id)}/pdf" target="_blank" rel="noopener">Recibo ${escapeHtml(payment.receipt.receipt_number)} (PDF)</a>`
          : payment.status !== "reversed"
            ? `<button class="button button-quiet" type="button" data-issue-receipt="${escapeHtml(payment.id)}">Emitir recibo</button>`
            : ""}
      </article>`).join("") || '<p>Ainda não existem pagamentos registados.</p>'}</div>
      <h3>Histórico de alterações</h3>
      <ol class="finance-audit-list">${details.history.map((entry) => `<li>
        <strong>${escapeHtml(entry.event_type)}</strong><span>${escapeHtml(formatDateTime(entry.created_at))}${entry.actor_user_id ? ` · responsável ${escapeHtml(entry.actor_user_id)}` : " · sistema"}</span>
        ${entry.reason ? `<p>Motivo: ${escapeHtml(entry.reason)}</p>` : ""}
        ${entry.previous_values ? `<pre>${escapeHtml(JSON.stringify(entry.previous_values))}</pre>` : ""}
        ${entry.new_values ? `<pre>${escapeHtml(JSON.stringify(entry.new_values))}</pre>` : ""}
      </li>`).join("")}</ol>
    </div>`;
    document.body.append(dialog);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.querySelector(".close-button").addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.querySelectorAll(".finance-allocation-input").forEach((input) => {
      input.addEventListener("input", () => {
        const total = [...dialog.querySelectorAll(".finance-allocation-input")]
          .reduce((sum, item) => sum + Number(item.value || 0), 0);
        dialog.querySelector('#finance-payment-form [name="amount"]').value = total.toFixed(2);
      });
    });
    dialog.querySelector("#finance-payment-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const submit = form.querySelector('button[type="submit"]');
      const allocations = [...dialog.querySelectorAll(".finance-allocation-input")]
        .map((input) => ({ installment_id: input.dataset.installmentId, amount: input.value }))
        .filter((allocation) => Number(allocation.amount) > 0);
      if (allocations.length === 0) {
        showToast("Indique a distribuição do pagamento pelas prestações.", "error");
        return;
      }
      submit.disabled = true;
      try {
        const paidAt = form.elements.namedItem("paid_at").value;
        const payment = await api.request(`/finance/enrollments/${enrollmentId}/payments`, {
          method: "POST",
          body: {
            idempotency_key: crypto.randomUUID(),
            amount: form.elements.namedItem("amount").value,
            paid_at: paidAt || undefined,
            allocations,
          },
        });
        showToast(`Pagamento ${payment.id} registado com distribuição confirmada.`);
        dialog.close();
        await Promise.all([loadFinanceReport(), openEnrollmentFinance(enrollmentId)]);
      } catch (error) {
        showToast(error.message, "error");
        submit.disabled = false;
      }
    });
    dialog.querySelector("#finance-plan-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await api.request(`/finance/enrollments/${enrollmentId}/plan`, {
          method: "PUT",
          body: {
            installment_count: Number(form.elements.namedItem("installment_count").value),
            reason: form.elements.namedItem("reason").value,
          },
        });
        showToast("Plano financeiro atualizado.");
        dialog.close();
        await Promise.all([loadFinanceReport(), openEnrollmentFinance(enrollmentId)]);
      } catch (error) {
        showToast(error.message, "error");
        button.disabled = false;
      }
    });
    dialog.querySelectorAll("[data-issue-receipt]").forEach((button) => {
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          await api.request(`/finance/payments/${button.dataset.issueReceipt}/receipt`, { method: "POST" });
          showToast("Recibo emitido sem criar um novo pagamento.");
          dialog.close();
          await openEnrollmentFinance(enrollmentId);
        } catch (error) {
          showToast(error.message, "error");
          button.disabled = false;
        }
      });
    });
    dialog.querySelectorAll("[data-reverse-payment]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const reason = form.elements.namedItem("reason").value;
        if (!window.confirm("A reversão preserva o pagamento e restaura os saldos alocados. Continuar?")) return;
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
          await api.request(`/finance/payments/${form.dataset.reversePayment}/reversal`, {
            method: "POST",
            body: { reason },
          });
          showToast("Pagamento revertido e histórico preservado.");
          dialog.close();
          await Promise.all([loadFinanceReport(), openEnrollmentFinance(enrollmentId)]);
        } catch (error) {
          showToast(error.message, "error");
          button.disabled = false;
        }
      });
    });
    dialog.showModal();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function renderFinancialSettingsPage() {
  state.currentPage = "financial-settings";
  renderShell(
    "financial-settings",
    `${workflowHeading("Configuração financeira", "Configure os parâmetros globais e os preços padrão por curso. Os planos existentes permanecem inalterados.")}<section class="panel workflow-panel" id="financial-settings-panel">${loadingMarkup()}</section>`,
  );
  const target = app.querySelector("#financial-settings-panel");
  try {
    const [settings, courses] = await Promise.all([
      api.request("/finance/settings"),
      api.request("/finance/courses"),
    ]);
    target.innerHTML = `<form class="settings-form" id="financial-global-settings">
      <h2>Parâmetros globais</h2><div class="form-grid">
        <label class="field"><span>Acréscimo por prestação (%)</span><input name="installment_rate_percentage" type="number" min="0" max="99999.9999" step="0.0001" required value="${escapeHtml(settings.installment_rate_percentage)}"></label>
        <label class="field"><span>Número máximo global de prestações</span><input name="maximum_installments" type="number" min="1" max="65535" step="1" required value="${settings.maximum_installments}"></label>
        <label class="field"><span>Motivo da alteração</span><input name="reason" minlength="3" maxlength="1000" required></label>
        <button class="button button-primary" type="submit">Guardar parâmetros</button>
      </div>
    </form>
    <div class="finance-course-settings"><h2>Preços padrão e limites por curso</h2>
      <div class="table-wrap"><table><thead><tr><th>Curso</th><th>Preço padrão (Kz)</th><th>Máximo de prestações específico</th><th>Motivo</th><th></th></tr></thead>
      <tbody>${courses.data.map((course) => `<tr><td>${escapeHtml(course.name)}</td>
        <td colspan="4"><form class="finance-course-form" data-finance-course="${escapeHtml(course.id)}">
          <label class="sr-only" for="course-price-${escapeHtml(course.id)}">Preço padrão de ${escapeHtml(course.name)}</label>
          <input id="course-price-${escapeHtml(course.id)}" name="default_price" type="number" min="0" step="0.01" required value="${escapeHtml(course.default_price)}">
          <label class="sr-only" for="course-limit-${escapeHtml(course.id)}">Limite de prestações de ${escapeHtml(course.name)}</label>
          <input id="course-limit-${escapeHtml(course.id)}" name="installment_limit" type="number" min="1" max="65535" step="1" placeholder="Usar limite global" value="${course.installment_limit ?? ""}">
          <input name="reason" type="text" minlength="3" maxlength="1000" required placeholder="Motivo da alteração" aria-label="Motivo da alteração">
          <button class="button button-quiet" type="submit">Guardar</button>
        </form></td></tr>`).join("") || '<tr><td colspan="5">Ainda não existem cursos.</td></tr>'}</tbody></table></div>
    </div>`;
    target.querySelector("#financial-global-settings").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await api.request("/finance/settings", {
          method: "PATCH",
          body: {
            installment_rate_percentage: form.elements.namedItem("installment_rate_percentage").value,
            maximum_installments: Number(form.elements.namedItem("maximum_installments").value),
            reason: form.elements.namedItem("reason").value,
          },
        });
        showToast("Parâmetros financeiros globais atualizados.");
      } catch (error) {
        showToast(error.message, "error");
      } finally {
        button.disabled = false;
      }
    });
    target.querySelectorAll("[data-finance-course]").forEach((form) => {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
          const limit = form.elements.namedItem("installment_limit").value;
          await api.request(`/finance/courses/${form.dataset.financeCourse}`, {
            method: "PATCH",
            body: {
              default_price: form.elements.namedItem("default_price").value,
              installment_limit: limit ? Number(limit) : null,
              reason: form.elements.namedItem("reason").value,
            },
          });
          showToast("Preço padrão e limite do curso atualizados; turmas e planos existentes não foram alterados.");
        } catch (error) {
          showToast(error.message, "error");
        } finally {
          button.disabled = false;
        }
      });
    });
  } catch (error) {
    target.innerHTML = errorMarkup(error.message);
  }
}

async function openGradebook(assessmentId) {
  let payload;
  try {
    payload = await api.request(
      `/academic/assessments/${assessmentId}/gradebook`,
    );
  } catch (error) {
    showToast(error.message, "error");
    return;
  }
  const trainer = state.user.role === "trainer";
  const operator = state.user.role === "institution_staff";
  const locked = payload.students.some((student) =>
    ["submitted", "published", "correction_requested"].includes(student.status),
  );
  const dialog = document.createElement("dialog");
  dialog.className = "form-dialog";
  dialog.innerHTML = `<form class="form-card" id="gradebook-form">
    <div class="form-header"><div><span class="eyebrow">${escapeHtml(payload.assessment.course_name)} · ${escapeHtml(payload.assessment.class_name)}</span>
      <h2>Pauta · ${escapeHtml(payload.assessment.title)}</h2>
      <p>${escapeHtml(payload.assessment.module_name ?? "Módulo")} · ${escapeHtml(payload.assessment.assessment_type_name ?? "Avaliação")} · máximo ${escapeHtml(payload.assessment.max_score)}</p>
    </div><button class="close-button" type="button" aria-label="Fechar">×</button></div>
    <div class="form-error" id="gradebook-error" role="alert"></div>
    ${locked && trainer ? '<p class="warning-note">Esta pauta já foi submetida ou publicada e não pode ser editada diretamente.</p>' : ""}
    ${
      payload.students.length
        ? `<div class="gradebook-list"><div class="gradebook-header"><span>Formando</span><span>Nota</span><span>Estado</span></div>
      ${payload.students
        .map(
          (student) => `<label class="gradebook-row">
        <span>${escapeHtml(student.name)}</span>
        <input type="number" min="0" max="${escapeHtml(payload.assessment.max_score)}" step="0.01" value="${student.score === null ? "" : escapeHtml(student.score)}" data-enrollment-id="${escapeHtml(student.enrollment_id)}" ${trainer && !locked ? "required" : "disabled"}>
        <span>${badgeMarkup(student.status)}</span>
      </label>`,
        )
        .join("")}</div>`
        : emptyMarkup(
            "Sem formandos inscritos",
            "A turma ainda não tem inscrições ativas.",
          )
    }
    <div class="form-footer"><span>${payload.students.length} inscrições ativas</span>
      ${trainer && !locked ? '<button class="button button-primary" type="submit">Submeter pauta</button>' : ""}
      ${operator ? '<button class="button button-primary" id="gradebook-publish" type="button">Validar e publicar</button>' : ""}
    </div>
  </form>`;
  document.body.append(dialog);
  dialog.showModal();
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.querySelector(".close-button").addEventListener("click", close);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  dialog
    .querySelector("#gradebook-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      const entries = [...form.querySelectorAll("[data-enrollment-id]")].map(
        (input) => ({
          enrollment_id: input.dataset.enrollmentId,
          score: Number(input.value),
        }),
      );
      button.disabled = true;
      try {
        const result = await api.request(
          `/academic/assessments/${assessmentId}/submit`,
          {
            method: "POST",
            body: { entries },
          },
        );
        showToast(`Pauta submetida: ${result.submitted} notas.`);
        close();
        if (
          state.currentPage === "results" ||
          state.currentPage === "assessments"
        )
          loadModuleData(state.currentPage);
      } catch (error) {
        const box = form.querySelector("#gradebook-error");
        box.textContent = error.message;
        box.classList.add("visible");
        button.disabled = false;
      }
    });
  dialog
    .querySelector("#gradebook-publish")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const result = await api.request(
          `/academic/assessments/${assessmentId}/publish`,
          { method: "POST" },
        );
        showToast(`${result.published} resultados publicados.`);
        close();
        if (
          state.currentPage === "results" ||
          state.currentPage === "assessments"
        )
          loadModuleData(state.currentPage);
      } catch (error) {
        const box = dialog.querySelector("#gradebook-error");
        box.textContent = error.message;
        box.classList.add("visible");
        button.disabled = false;
      }
    });
}

function openCorrectionRequest(resultId) {
  const dialog = document.createElement("dialog");
  dialog.className = "form-dialog";
  dialog.innerHTML = `<form class="form-card" id="correction-request-form">
    <div class="form-header"><div><span class="eyebrow">Resultados</span><h2>Pedido de correção</h2><p>Explique o motivo. A nota só será alterada após autorização do operador.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div>
    <div class="form-error" id="correction-error" role="alert"></div>
    <label class="field"><span>Justificação (mínimo 5 caracteres)</span><textarea name="reason" minlength="5" maxlength="1000" required></textarea></label>
    <div class="form-footer"><button class="button button-quiet" data-cancel type="button">Cancelar</button><button class="button button-primary" type="submit">Enviar pedido</button></div>
  </form>`;
  document.body.append(dialog);
  dialog.showModal();
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.querySelector(".close-button").addEventListener("click", close);
  dialog.querySelector("[data-cancel]").addEventListener("click", close);
  dialog
    .querySelector("#correction-request-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await api.request(`/academic/results/${resultId}/correction-request`, {
          method: "POST",
          body: { reason: form.elements.namedItem("reason").value },
        });
        showToast("Pedido de correção enviado ao operador.");
        close();
        await loadModuleData("results");
      } catch (error) {
        const box = form.querySelector("#correction-error");
        box.textContent = error.message;
        box.classList.add("visible");
        button.disabled = false;
      }
    });
}

async function openCorrectionReview() {
  const dialog = document.createElement("dialog");
  dialog.className = "form-dialog";
  dialog.innerHTML = `<section class="form-card">
    <div class="form-header"><div><span class="eyebrow">Validação</span><h2>Pedidos de correção</h2><p>Autorize uma nota substituta ou recuse o pedido. A alteração fica registada no histórico.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div>
    <div id="correction-list">${loadingMarkup()}</div>
  </section>`;
  document.body.append(dialog);
  dialog.showModal();
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.querySelector(".close-button").addEventListener("click", close);
  const target = dialog.querySelector("#correction-list");
  try {
    const payload = await api.request("/academic/corrections");
    target.innerHTML = payload.data.length
      ? `<div class="correction-list">${payload.data
          .map(
            (item) => `
      <article class="correction-item" data-correction-id="${escapeHtml(item.id)}">
        <span class="eyebrow">${escapeHtml(item.class_name)} · ${escapeHtml(item.assessment_title)}</span>
        <h3>${escapeHtml(item.student_name)}</h3><p>${escapeHtml(item.reason)}</p>
        <p>Nota atual: <strong>${escapeHtml(item.old_score)}</strong> / ${escapeHtml(item.max_score)}</p>
        <label class="field"><span>Nova nota, se autorizar</span><input data-new-score type="number" min="0" max="${escapeHtml(item.max_score)}" step="0.01"></label>
        <div class="row-actions"><button class="button button-primary" data-resolve="approve" type="button">Autorizar</button><button class="button button-quiet" data-resolve="reject" type="button">Recusar</button></div>
      </article>`,
          )
          .join("")}</div>`
      : emptyMarkup(
          "Sem pedidos pendentes",
          "Novos pedidos justificados aparecerão aqui.",
        );
    target.querySelectorAll("[data-resolve]").forEach((button) => {
      button.addEventListener("click", async () => {
        const item = button.closest("[data-correction-id]");
        const approved = button.dataset.resolve === "approve";
        const scoreControl = item.querySelector("[data-new-score]");
        if (approved && scoreControl.value === "") {
          scoreControl.focus();
          return;
        }
        button.disabled = true;
        try {
          await api.request(
            `/academic/corrections/${item.dataset.correctionId}/resolve`,
            {
              method: "POST",
              body: approved
                ? { approved: true, new_score: Number(scoreControl.value) }
                : { approved: false },
            },
          );
          showToast(
            approved
              ? "Correção autorizada; a pauta aguarda publicação."
              : "Pedido de correção recusado.",
          );
          item.remove();
          if (!target.querySelector("[data-correction-id]")) {
            target.innerHTML = emptyMarkup(
              "Sem pedidos pendentes",
              "Todos os pedidos foram tratados.",
            );
          }
          if (state.currentPage === "results") loadModuleData("results");
        } catch (error) {
          showToast(error.message, "error");
          button.disabled = false;
        }
      });
    });
  } catch (error) {
    target.innerHTML = errorMarkup(error.message);
  }
}

function fieldControl(field, value, id) {
  const controlId = `field-${field.name}`;
  const required = field.required ? "required" : "";
  const maxLength = field.maxLength ? `maxlength="${field.maxLength}"` : "";
  const placeholder = field.type === "relation" ? "A carregar opções…" : "";
  if (field.type === "textarea") {
    return `<textarea id="${controlId}" name="${field.name}" ${required} ${maxLength}>${escapeHtml(value ?? "")}</textarea>`;
  }
  if (field.type === "select" || field.type === "relation") {
    const options = field.options ?? [];
    const optionSelected = (option) =>
      ["true", "false"].includes(option) &&
      ["is_active", "is_archived"].includes(field.name)
        ? String(flagEnabled(value)) === option
        : String(value) === option;
    return `<select id="${controlId}" name="${field.name}" data-relation="${field.type === "relation" ? escapeHtml(field.endpoint) : ""}" data-display="${field.display ? escapeHtml(field.display.join(",")) : ""}" ${required}>
      <option value="">${field.type === "relation" ? placeholder : "Selecione…"}</option>
      ${options.map((option) => `<option value="${escapeHtml(option)}" ${optionSelected(option) ? "selected" : ""}>${escapeHtml(field.optionLabels?.[option] ?? statusLabel(option))}</option>`).join("")}
    </select>`;
  }
  const inputValue =
    field.type === "datetime-local" && value
      ? String(value).replace(" ", "T").slice(0, 16)
      : (value ?? "");
  return `<input id="${controlId}" name="${field.name}" type="${field.type ?? "text"}" value="${escapeHtml(inputValue)}" ${required} ${maxLength} ${field.min ? `min="${field.min}"` : ""} ${field.max ? `max="${field.max}"` : ""} ${field.step ? `step="${field.step}"` : ""} ${field.type === "email" ? 'autocomplete="email"' : ""} ${placeholder ? `placeholder="${placeholder}"` : ""}>`;
}

function luandaToday(instant = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    calendar: "gregory",
    day: "2-digit",
    month: "2-digit",
    timeZone: "Africa/Luanda",
    year: "numeric",
  }).formatToParts(instant);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function updateClassDateValidation(dialog, creating) {
  const startInput = dialog.querySelector('[name="starts_on"]');
  const endInput = dialog.querySelector('[name="ends_on"]');
  const startError = dialog.querySelector('[data-date-error="starts_on"]');
  const endError = dialog.querySelector('[data-date-error="ends_on"]');
  if (!startInput || !endInput || !startError || !endError) return true;

  const today = luandaToday();
  if (creating) startInput.min = today;
  else startInput.removeAttribute("min");
  endInput.min = creating
    ? (startInput.value > today ? startInput.value : today)
    : startInput.value;

  const startMessages = [];
  const endMessages = [];
  if (creating && startInput.value && startInput.value < today) {
    startMessages.push("A data de início não pode ser anterior a hoje (Africa/Luanda).");
  }
  if (creating && endInput.value && endInput.value < today) {
    endMessages.push("A data de fim não pode ser anterior a hoje (Africa/Luanda).");
  }
  if (startInput.value && endInput.value && endInput.value < startInput.value) {
    endMessages.push("A data de fim tem de ser igual ou posterior à data de início.");
  }

  startError.textContent = startMessages.join(" ");
  startError.classList.toggle("visible", startMessages.length > 0);
  endError.textContent = endMessages.join(" ");
  endError.classList.toggle("visible", endMessages.length > 0);
  return startMessages.length === 0 && endMessages.length === 0;
}

function relationUnavailable(record) {
  const isFalse = (value) => value === false || value === 0 || value === "0";
  const isTrue = (value) => value === true || value === 1 || value === "1";
  if (record.is_active !== undefined && isFalse(record.is_active)) return true;
  if (isTrue(record.is_archived)) return true;
  if (["completed", "cancelled", "suspended"].includes(record.status))
    return true;
  if (record.closed_at) return true;
  return false;
}

async function populateRelations(dialog) {
  const selects = [...dialog.querySelectorAll("select[data-relation]")];
  await Promise.all(
    selects.map(async (select) => {
      const endpoint = select.dataset.relation;
      if (!endpoint || endpoint === "curriculum") return;
      try {
        const payload = await api.request(`/${endpoint}`, {
          query: { limit: 100, offset: 0, active_only: true },
        });
        const displayFields = select.dataset.display.split(",").filter(Boolean);
        const current = select.dataset.currentValue ?? "";
        const options = payload.data.filter(
          (record) => !relationUnavailable(record),
        );
        if (
          current &&
          !options.some((record) => String(record.id) === current)
        ) {
          const currentRecord =
            payload.data.find((record) => String(record.id) === current) ??
            (await api.request(`/${endpoint}/${current}`));
          const inactive = relationUnavailable(currentRecord);
          options.push({ ...currentRecord, inactive });
        }
        select.innerHTML = `<option value="">Selecione…</option>${options
          .map((record) => {
            const label =
              displayFields
                .map((field) => record[field] ?? "")
                .filter(Boolean)
                .join(" ")
                .trim() || "Registo sem designação";
            return `<option value="${escapeHtml(record.id)}" ${record.inactive ? "disabled" : ""} ${String(record.id) === current ? "selected" : ""}>${escapeHtml(label)}${record.inactive ? " (inativo; relação atual)" : ""}</option>`;
          })
          .join("")}`;
        select.__searchableSelect?.refresh();
      } catch (error) {
        select.innerHTML = `<option value="">Não foi possível carregar opções</option>`;
        select.disabled = true;
        showToast(error.message, "error");
      }
    }),
  );
}

function apiValidationMessage(error) {
  if (error.details?.length) {
    return error.details
      .map((item) => `${item.path || "Dados"}: ${item.message}`)
      .join(" · ");
  }
  return error.message;
}

async function openResourceForm(page, record = null, onCreated = null) {
  const definition = modules[page];
  const existing = Boolean(record);
  if (
    (existing && !canEditModule(page)) ||
    (!existing && !canCreateModule(page))
  ) {
    showToast("Não tem permissões para executar esta operação.", "error");
    return;
  }
  const fields = definition.fields
    .filter((field) => !field.updateOnly || existing)
    .filter((field) => !["is_active", "is_archived"].includes(field.name))
    .filter((field) => !(page === "enrollments" && field.name === "status" && !existing))
    .filter(
      (field) =>
        !existing ||
        !definition.composite ||
        !["class_id", "trainer_id"].includes(field.name),
    )
    .map((field) => {
      if (page === "enrollments" && field.name === "status") {
        const transitions = {
          pending: ["confirmed", "cancelled", "deserted"],
          confirmed: ["cancelled", "deserted"],
        };
        return { ...field, options: transitions[record?.status] ?? [] };
      }
      return existing && field.name === "password"
        ? { ...field, required: false, label: "Nova palavra-passe (opcional)" }
        : existing && field.name === "email"
          ? { ...field, required: true }
          : field;
    });
  let curriculumModules = [];
  if (page === "courses") {
    if (existing) {
      try {
        const curriculum = await api.request(
          `/courses/${record.id}/curriculum`,
        );
        curriculumModules = curriculum.data;
      } catch (error) {
        showToast(error.message, "error");
        return;
      }
    } else {
      curriculumModules = [emptyCurriculumModule()];
    }
  }
  const dialog = document.createElement("dialog");
  dialog.className = "form-dialog";
  dialog.setAttribute("aria-labelledby", "resource-form-title");
  dialog.innerHTML = `<form class="form-card" id="resource-form">
    <div class="form-header"><div><span class="eyebrow">${existing ? "Atualização" : "Novo registo"}</span><h2 id="resource-form-title">${existing ? "Editar" : "Criar"} ${escapeHtml(definition.singular)}</h2><p>Preencha os campos de acordo com os dados do registo.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div>
    <div class="form-error" id="resource-form-error" role="alert"></div>
    <div class="form-grid">${fields.map((field) => `<div class="field${field.full ? " full-width" : ""}"><label for="field-${field.name}">${escapeHtml(field.label)}${field.required ? " *" : ""}</label>${fieldControl(field, record?.[field.name])}${page === "classes" && ["starts_on", "ends_on"].includes(field.name) ? `<div class="form-error date-field-error" data-date-error="${field.name}" role="alert"></div>` : ""}</div>`).join("")}</div>
    ${page === "enrollments" && !existing && state.user.role === "institution_staff" ? '<button class="button button-quiet" type="button" data-register-student>＋ Registar formando nesta inscrição</button>' : ""}
    ${
      page === "courses"
        ? `<section class="curriculum-editor" aria-labelledby="curriculum-title">
      <div class="curriculum-heading"><div><h3 id="curriculum-title">Plano curricular</h3><p>Adicione pelo menos um módulo e defina a ordem de apresentação.</p></div><button class="button button-quiet" type="button" data-add-curriculum-module>＋ Adicionar módulo</button></div>
      <div class="curriculum-module-list" id="curriculum-module-list"></div>
    </section>`
        : ""
    }
    <div class="form-footer"><button class="button button-quiet" type="button" data-form-cancel>Cancelar</button><button class="button button-primary" type="submit">${existing ? "Guardar alterações" : "Criar registo"}</button></div>
  </form>`;
  document.body.append(dialog);
  if (page === "classes") {
    const form = dialog.querySelector("#resource-form");
    form.addEventListener("input", (event) => {
      if (["starts_on", "ends_on"].includes(event.target.name)) {
        updateClassDateValidation(dialog, !existing);
      }
    });
    form.addEventListener("invalid", (event) => {
      if (["starts_on", "ends_on"].includes(event.target.name)) {
        updateClassDateValidation(dialog, !existing);
      }
    }, true);
    updateClassDateValidation(dialog, !existing);
  }
  if (page === "courses") {
    const moduleList = dialog.querySelector("#curriculum-module-list");
    const captureCurriculumModules = () => {
      curriculumModules = [
        ...moduleList.querySelectorAll(".curriculum-module"),
      ].map((item) => {
        const values = Object.fromEntries(
          [...item.querySelectorAll("[data-module-field]")].map((control) => [
            control.dataset.moduleField,
            control.value,
          ]),
        );
        if (item.dataset.moduleId) values.id = item.dataset.moduleId;
        return values;
      });
    };
    const renderCurriculumModules = () => {
      moduleList.innerHTML = curriculumModules
        .map(
          (module, index) => `
        <fieldset class="curriculum-module" data-module-id="${escapeHtml(module.id ?? "")}">
          <legend>Módulo ${index + 1}</legend>
          <div class="curriculum-module-actions">
            <button class="icon-button" type="button" data-module-action="up" aria-label="Mover módulo ${index + 1} para cima" ${index === 0 ? "disabled" : ""}>↑</button>
            <button class="icon-button" type="button" data-module-action="down" aria-label="Mover módulo ${index + 1} para baixo" ${index === curriculumModules.length - 1 ? "disabled" : ""}>↓</button>
            <button class="icon-button danger" type="button" data-module-action="remove" aria-label="Remover módulo ${index + 1}" ${curriculumModules.length <= 1 ? "disabled" : ""}>⌫</button>
          </div>
          <div class="form-grid">
            <div class="field"><label for="curriculum-${index}-name">Nome do módulo *</label><input id="curriculum-${index}-name" data-module-field="name" maxlength="150" required value="${escapeHtml(module.name ?? "")}"></div>
            <div class="field"><label for="curriculum-${index}-position">Ordem</label><input id="curriculum-${index}-position" type="number" value="${index + 1}" readonly aria-label="Ordem do módulo ${index + 1}"></div>
            <div class="field full-width"><label for="curriculum-${index}-description">Descrição *</label><textarea id="curriculum-${index}-description" data-module-field="description" maxlength="20000" required>${escapeHtml(module.description ?? "")}</textarea></div>
            <div class="field"><label for="curriculum-${index}-theory">Horas teóricas *</label><input id="curriculum-${index}-theory" data-module-field="theory_hours" type="number" min="0" max="99999.99" step="0.01" required value="${escapeHtml(module.theory_hours ?? "")}"></div>
            <div class="field"><label for="curriculum-${index}-practice">Horas práticas *</label><input id="curriculum-${index}-practice" data-module-field="practice_hours" type="number" min="0" max="99999.99" step="0.01" required value="${escapeHtml(module.practice_hours ?? "")}"></div>
            <div class="field full-width"><label for="curriculum-${index}-contents">Conteúdos programáticos *</label><textarea id="curriculum-${index}-contents" data-module-field="contents" maxlength="100000" required>${escapeHtml(module.contents ?? "")}</textarea></div>
          </div>
        </fieldset>`,
        )
        .join("");
    };
    renderCurriculumModules();
    dialog
      .querySelector("[data-add-curriculum-module]")
      .addEventListener("click", () => {
        captureCurriculumModules();
        curriculumModules.push(emptyCurriculumModule());
        renderCurriculumModules();
      });
    moduleList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-module-action]");
      if (!button || button.disabled) return;
      const item = button.closest("[data-module-id]");
      const index = [...moduleList.children].indexOf(item);
      const action = button.dataset.moduleAction;
      captureCurriculumModules();
      if (action === "remove") {
        if (curriculumModules.length <= 1) return;
        curriculumModules.splice(index, 1);
      } else {
        const target = action === "up" ? index - 1 : index + 1;
        if (target < 0 || target >= curriculumModules.length) return;
        [curriculumModules[index], curriculumModules[target]] = [
          curriculumModules[target],
          curriculumModules[index],
        ];
      }
      renderCurriculumModules();
    });
  }
  for (const select of dialog.querySelectorAll("select[data-relation]")) {
    select.dataset.currentValue =
      record?.[select.name] == null ? "" : String(record[select.name]);
  }
  dialog.showModal();
  await populateRelations(dialog);
  initSearchableSelects(dialog);
  dialog.querySelector("[data-register-student]")?.addEventListener("click", () => {
    void openResourceForm("students", null, (student) => {
      const select = dialog.querySelector('[name="student_id"]');
      if (!select || !student?.id) return;
      select.add(new Option(
        `${student.first_name} ${student.last_name}`.trim(),
        String(student.id), true, true,
      ));
      select.value = String(student.id);
      select.__searchableSelect?.refresh();
    });
  });
  if (page === "assessments") {
    const classSelect = dialog.querySelector("#field-class_id");
    const moduleSelect = dialog.querySelector("#field-module_id");
    const loadModules = async (preserveCurrent = false) => {
      moduleSelect.disabled = true;
      moduleSelect.innerHTML = '<option value="">A carregar módulos…</option>';
      moduleSelect.__searchableSelect?.refresh();
      if (!classSelect.value) {
        moduleSelect.innerHTML =
          '<option value="">Selecione primeiro a turma</option>';
        moduleSelect.__searchableSelect?.refresh();
        return;
      }
      try {
        const curriculum = await api.request(
          `/academic/classes/${classSelect.value}/modules`,
        );
        const selected = preserveCurrent ? String(record?.module_id ?? "") : "";
        moduleSelect.innerHTML = `<option value="">Selecione…</option>${curriculum.data
          .map(
            (module) =>
              `<option value="${escapeHtml(module.id)}" ${String(module.id) === selected ? "selected" : ""}>${escapeHtml(module.name)}</option>`,
          )
          .join("")}`;
        moduleSelect.disabled = curriculum.data.length === 0;
        moduleSelect.__searchableSelect?.refresh();
      } catch (error) {
        moduleSelect.innerHTML =
          '<option value="">Não foi possível carregar módulos</option>';
        moduleSelect.__searchableSelect?.refresh();
        showToast(error.message, "error");
      }
    };
    classSelect.addEventListener("change", () => loadModules(false));
    await loadModules(existing);
  }

  const close = () => {
    dialog.close();
    dialog.remove();
  };
  dialog.querySelector(".close-button").addEventListener("click", close);
  dialog.querySelector("[data-form-cancel]").addEventListener("click", close);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  dialog
    .querySelector("#resource-form")
    .addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (page === "classes" && !updateClassDateValidation(dialog, !existing)) {
        const invalidDate = dialog.querySelector(".date-field-error.visible")
          ?.previousElementSibling;
        invalidDate?.focus();
        return;
      }
      const submit = form.querySelector('button[type="submit"]');
      const errorBox = form.querySelector("#resource-form-error");
      const body = {};
      for (const field of fields) {
        const control = form.elements.namedItem(field.name);
        if (!control) continue;
        let value = control.value;
        if (
          existing &&
          page === "users" &&
          field.name === "password" &&
          value === ""
        ) {
          continue;
        }
        if (value === "" && !field.required) {
          if (field.nullable) body[field.name] = null;
          continue;
        }
        if (value === "" && field.required) {
          control.focus();
          return;
        }
        if (["is_active", "is_archived"].includes(field.name)) {
          body[field.name] = value === "true";
          continue;
        }
        if (field.type === "number") value = Number(value);
        body[field.name] = value;
      }
      if (page === "courses") {
        curriculumModules = [
          ...dialog.querySelectorAll(".curriculum-module"),
        ].map((item) => {
          const values = Object.fromEntries(
            [...item.querySelectorAll("[data-module-field]")].map((control) => [
              control.dataset.moduleField,
              control.value,
            ]),
          );
          if (item.dataset.moduleId) values.id = item.dataset.moduleId;
          return values;
        });
        if (!existing || curriculumModules.length > 0) {
          body.modules = curriculumModules;
        }
      }
      submit.disabled = true;
      submit.innerHTML =
        '<span class="spinner" aria-hidden="true"></span> A guardar…';
      errorBox.classList.remove("visible");
      try {
        let path = `/${definition.endpoint}`;
        let method = existing ? "PATCH" : "POST";
        let requestBody = body;
        if (page === "courses") {
          requestBody = {
            ...Object.fromEntries(
              fields
                .map((field) => [field.name, body[field.name]])
                .filter(([, value]) => value !== undefined),
            ),
            modules: body.modules,
          };
          if (existing) {
            path += `/${record.id}`;
          }
        } else if (existing) {
          const key = recordKey(record, definition);
          path += `/${key}`;
        }
        const saved = await api.request(path, { method, body: requestBody });
        close();
        showToast(
          `${definition.singular[0].toUpperCase()}${definition.singular.slice(1)} ${existing ? "atualizado" : "criado"} com sucesso.`,
        );
        if (!existing && typeof onCreated === "function") onCreated(saved);
        else await loadModuleData(page);
      } catch (error) {
        errorBox.textContent = apiValidationMessage(error);
        errorBox.classList.add("visible");
        if (page === "classes" && error.details?.length) {
          for (const detail of error.details) {
            if (!["starts_on", "ends_on"].includes(detail.path)) continue;
            const dateError = dialog.querySelector(`[data-date-error="${detail.path}"]`);
            if (!dateError) continue;
            dateError.textContent = detail.message;
            dateError.classList.add("visible");
          }
        }
        submit.disabled = false;
        submit.textContent = existing ? "Guardar alterações" : "Criar registo";
      }
    });
}

function emptyCurriculumModule() {
  return {
    name: "",
    description: "",
    theory_hours: "",
    practice_hours: "",
    contents: "",
  };
}

async function openWaitlistView(classRecord) {
  try {
    const payload = await api.request(`/academic/classes/${classRecord.id}/waitlist`);
    const dialog = document.createElement("dialog");
    dialog.className = "form-dialog curriculum-view-dialog";
    dialog.setAttribute("aria-labelledby", "waitlist-view-title");
    dialog.innerHTML = `<section class="form-card">
      <div class="form-header"><div><span class="eyebrow">Turma</span><h2 id="waitlist-view-title">Lista de espera · ${escapeHtml(classRecord.name)}</h2><p>Consulte a ordem de entrada e decida ofertas provisórias.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div>
      <div id="waitlist-list">${loadingMarkup()}</div>
      <div class="form-footer"><button class="button button-primary" type="button" data-add-waitlist>Adicionar candidato</button><button class="button button-quiet" type="button" data-waitlist-close>Fechar</button></div>
    </section>`;
    document.body.append(dialog);
    dialog.showModal();

    const list = dialog.querySelector("#waitlist-list");
    const renderList = () => {
      if (!payload.data.length) {
        list.innerHTML = emptyMarkup("Lista vazia", "Não existem candidatos nesta turma.");
        return;
      }
      list.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Posição</th><th>Candidato</th><th>Estado</th><th>Entrada</th><th>Ações</th></tr></thead><tbody>${payload.data.map((entry) => `<tr>
        <td>${Number(entry.position_entered)}</td>
        <td>${escapeHtml(entry.student_name)}</td>
        <td>${badgeMarkup(entry.status)}</td>
        <td>${escapeHtml(formatDateTime(entry.entered_at))}</td>
        <td>${entry.status === "offered" ? `<button class="button button-primary" type="button" data-wait-action="accept" data-entry-id="${escapeHtml(entry.id)}">Aceitar</button> <button class="button button-quiet" type="button" data-wait-action="reject" data-entry-id="${escapeHtml(entry.id)}">Rejeitar</button>` : ""}
        ${["waiting", "offered"].includes(entry.status) ? `<button class="button button-quiet" type="button" data-wait-action="withdraw" data-entry-id="${escapeHtml(entry.id)}">Retirar</button>` : ""}</td>
      </tr>`).join("")}</tbody></table></div>`;
    };
    renderList();

    const close = () => {
      dialog.close();
      dialog.remove();
    };
    dialog.querySelector("[data-waitlist-close]").addEventListener("click", close);
    dialog.querySelector(".close-button").addEventListener("click", close);
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) close();
    });

    dialog.querySelector("[data-add-waitlist]").addEventListener("click", async () => {
      const studentPayload = await api.request("/students", { query: { limit: 100, offset: 0, active_only: true } });
      const studentId = window.prompt(
        "ID interno do formando:\n" +
        studentPayload.data.map((student) => `${student.id} — ${student.first_name} ${student.last_name}`).join("\n"),
      );
      if (!studentId) return;
      try {
        await api.request(`/academic/classes/${classRecord.id}/waitlist`, {
          method: "POST",
          body: { student_id: studentId.trim() },
        });
        showToast("Candidato colocado na lista de espera.");
        const refreshed = await api.request(`/academic/classes/${classRecord.id}/waitlist`);
        payload.data = refreshed.data;
        renderList();
      } catch (error) {
        showToast(error.message, "error");
      }
    });

    list.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-wait-action]");
      if (!button) return;
      const action = button.dataset.waitAction;
      let reason;
      if (action === "reject" || action === "withdraw") {
        reason = window.prompt(action === "reject" ? "Motivo da rejeição:" : "Motivo da retirada:");
        if (action === "reject" && !reason) return;
      }
      button.disabled = true;
      try {
        await api.request(`/academic/waitlist/${button.dataset.entryId}/${action}`, {
          method: "POST",
          body: reason ? { reason } : {},
        });
        showToast(action === "accept" ? "Oferta aceite." : action === "reject" ? "Oferta rejeitada." : "Candidatura retirada.");
        const refreshed = await api.request(`/academic/classes/${classRecord.id}/waitlist`);
        payload.data = refreshed.data;
        renderList();
      } catch (error) {
        showToast(error.message, "error");
      }
    });
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function openCurriculumView(course) {
  try {
    const payload = await api.request(`/courses/${course.id}/curriculum`);
    const dialog = document.createElement("dialog");
    dialog.className = "form-dialog curriculum-view-dialog";
    dialog.setAttribute("aria-labelledby", "curriculum-view-title");
    dialog.innerHTML = `<section class="form-card">
      <div class="form-header"><div><span class="eyebrow">Curso</span><h2 id="curriculum-view-title">Plano curricular · ${escapeHtml(course.name)}</h2><p>${payload.data.length} módulos, pela ordem de apresentação.</p></div><button class="close-button" type="button" aria-label="Fechar">×</button></div>
      <div class="curriculum-view-list">${payload.data
        .map(
          (module) => `
        <article class="curriculum-view-module">
          <span class="eyebrow">Módulo ${module.position}</span>
          <h3>${escapeHtml(module.name)}</h3>
          <p>${escapeHtml(module.description)}</p>
          <p class="curriculum-hours">Teóricas: ${escapeHtml(module.theory_hours)} h · Práticas: ${escapeHtml(module.practice_hours)} h</p>
          <details><summary>Conteúdos programáticos</summary><p class="curriculum-contents">${escapeHtml(module.contents)}</p></details>
        </article>`,
        )
        .join("")}</div>
      <div class="form-footer"><button class="button button-quiet" type="button" data-close>Fechar</button></div>
    </section>`;
    document.body.append(dialog);
    const close = () => {
      dialog.close();
      dialog.remove();
    };
    dialog.querySelector(".close-button").addEventListener("click", close);
    dialog.querySelector("[data-close]").addEventListener("click", close);
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) close();
    });
    dialog.showModal();
  } catch (error) {
    showToast(error.message, "error");
  }
}

function confirmDelete(page, record) {
  const definition = modules[page];
  const displayName =
    page === "trainer-assignments"
      ? [record.class_name, record.trainer_name].filter(Boolean).join(" · ")
      : ["trainers", "students"].includes(page)
        ? [record.first_name, record.last_name].filter(Boolean).join(" ")
        : page === "users"
          ? record.email
          : (definition.columns
              .map(([key]) => record[key])
              .find((value) => typeof value === "string" && value.trim()) ??
            definition.singular);
  document.querySelector("#confirm-title").textContent =
    `Eliminar ${definition.singular}?`;
  document.querySelector("#confirm-message").textContent =
    `O registo “${displayName}” só será eliminado se não tiver dependências. ` +
    `O histórico académico não será eliminado; se existirem relações, arquive ou desative o registo.`;
  confirmDialog.showModal();
  confirmDialog.addEventListener("close", async function onClose() {
    confirmDialog.removeEventListener("close", onClose);
    if (confirmDialog.returnValue !== "confirm") return;
    try {
      await api.request(
        `/${definition.endpoint}/${recordKey(record, definition)}`,
        { method: "DELETE" },
      );
      showToast(
        `${definition.singular[0].toUpperCase()}${definition.singular.slice(1)} eliminado.`,
      );
      await loadModuleData(page);
    } catch (error) {
      showToast(error.message, "error");
    }
  });
}

async function openTrainerAssignmentTransfer(page, record) {
  const definition = modules[page];
  const assignmentKey = recordKey(record, definition);
  try {
    const options = await api.request(
      `/${definition.endpoint}/${assignmentKey}/transfer-options`,
    );
    if (options.lessons.length === 0) {
      confirmDelete(page, record);
      return;
    }

    const dialog = document.createElement("dialog");
    dialog.className = "form-dialog curriculum-view-dialog";
    dialog.setAttribute("aria-labelledby", "trainer-transfer-title");
    dialog.innerHTML = `<form class="form-card" id="trainer-transfer-form">
      <div class="form-header"><div><span class="eyebrow">Atribuição a eliminar</span>
        <h2 id="trainer-transfer-title">Transferir aulas</h2>
        <p>${escapeHtml(options.assignment.class_name)} · ${escapeHtml(options.assignment.trainer_name)} · ${options.lessons.length} ${options.lessons.length === 1 ? "aula" : "aulas"}</p></div>
        <button class="close-button" type="button" aria-label="Fechar">×</button></div>
      <div class="form-error" id="trainer-transfer-error" role="alert"></div>
      <section class="curriculum-view-list" aria-label="Aulas afetadas">
        ${options.lessons.map((lesson) => `<article class="curriculum-view-module">
          <h3>${escapeHtml(lesson.title)}</h3>
          <p>${escapeHtml(lesson.module_name ?? "Sem módulo")}${lesson.location ? ` · ${escapeHtml(lesson.location)}` : ""}</p>
          <p class="curriculum-hours">${escapeHtml(formatDateTime(lesson.starts_at))} – ${escapeHtml(formatDateTime(lesson.ends_at))} · ${escapeHtml(statusLabel(lesson.status))}</p>
        </article>`).join("")}
      </section>
      ${options.candidates.length > 0 ? `<label class="field full-width" for="trainer-transfer-candidate"><span>Formador de destino</span>
        <select id="trainer-transfer-candidate" required>
          <option value="">Selecione um formador</option>
          ${options.candidates.map((candidate) => `<option value="${escapeHtml(candidate.id)}">${escapeHtml(candidate.name)}</option>`).join("")}
        </select></label>` : `<div class="empty-state"><strong>Sem formadores elegíveis</strong><p>Não existe outro formador atribuído à turma, ativo e sem conflitos de horário para receber estas aulas.</p></div>`}
      <div class="form-footer">
        <button class="button button-quiet" type="button" data-transfer-cancel>Cancelar</button>
        <button class="button button-danger" type="submit" ${options.candidates.length === 0 ? "disabled" : ""}>Transferir e eliminar atribuição</button>
      </div>
    </form>`;
    document.body.append(dialog);
    initSearchableSelects(dialog);

    const close = () => {
      dialog.close();
      dialog.remove();
    };
    dialog.querySelector(".close-button").addEventListener("click", close);
    dialog.querySelector("[data-transfer-cancel]").addEventListener("click", close);
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) close();
    });
    dialog.querySelector("#trainer-transfer-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const select = dialog.querySelector("#trainer-transfer-candidate");
      const candidate = options.candidates.find((item) => item.id === select?.value);
      if (!candidate) {
        select?.focus();
        return;
      }
      if (!window.confirm(
        `Transferir ${options.lessons.length} ${options.lessons.length === 1 ? "aula" : "aulas"} de ${options.assignment.trainer_name} para ${candidate.name} e eliminar a atribuição original? Presenças e avaliações serão preservadas.`,
      )) return;

      const submit = dialog.querySelector('button[type="submit"]');
      const errorBox = dialog.querySelector("#trainer-transfer-error");
      submit.disabled = true;
      submit.textContent = "A transferir…";
      errorBox.classList.remove("visible");
      try {
        const result = await api.request(
          `/${definition.endpoint}/${assignmentKey}/transfer`,
          { method: "POST", body: { new_trainer_id: candidate.id } },
        );
        close();
        showToast(`${result.transferred} ${result.transferred === 1 ? "aula transferida" : "aulas transferidas"}; atribuição eliminada.`);
        await loadModuleData(page);
      } catch (error) {
        errorBox.textContent = error.message;
        errorBox.classList.add("visible");
        submit.disabled = false;
        submit.textContent = "Transferir e eliminar atribuição";
      }
    });
    dialog.showModal();
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function boot() {
  try {
    await loadCsrf();
    const payload = await api.request("/auth/me");
    state.user = payload.user;
    if (!location.hash) location.hash = "#/dashboard";
    await renderRoute();
  } catch (error) {
    if (error.status === 401) {
      renderLogin();
      return;
    }
    app.innerHTML = `<section class="login-screen"><div class="login-card"><div class="login-brand"><span class="brand-mark">F</span><span class="brand-copy"><strong>Formação</strong><span>Gestão de cursos</span></span></div><span class="eyebrow">Ligação à API</span><h1>Não foi possível iniciar</h1><p class="login-intro">${escapeHtml(error.message)}</p><button class="button button-primary" id="retry-boot">Tentar novamente</button></div></section>`;
    app.querySelector("#retry-boot").addEventListener("click", boot);
  }
}

window.addEventListener("hashchange", renderRoute);
boot();
