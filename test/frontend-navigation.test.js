import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const appSource = await readFile(
  new URL("../public/app.js", import.meta.url),
  "utf8",
);
const searchableSelectSource = await readFile(
  new URL("../public/searchable-select.js", import.meta.url),
  "utf8",
);
const stylesSource = await readFile(
  new URL("../public/styles.css", import.meta.url),
  "utf8",
);

test("the lessons management page is not exposed in frontend navigation or routes", () => {
  assert.doesNotMatch(appSource, /page:\s*"lessons"/);
  assert.doesNotMatch(appSource, /^\s*lessons:\s*\{/m);
  assert.doesNotMatch(appSource, /"dashboard",\s*"classes",\s*"lessons"/);
  assert.match(appSource, /if \(modules\[requested\]\) return renderModule\(requested\);/);
});

test("trainer assignments remain in the navigation", () => {
  assert.match(appSource, /\{ page: "trainer-assignments", label: "Atribuições" \}/);
});

test("learners are not exposed as a standalone frontend module", () => {
  assert.doesNotMatch(appSource, /\{ page: "students", label: "Formandos" \}/);
  assert.match(appSource, /if \(requested === "students"\) \{\s*location\.hash = "#\/enrollments";/);
  assert.match(appSource, /data-register-student/);
  assert.match(appSource, /openResourceForm\("students", null, \(student\) =>/);
  assert.match(appSource, /select\.value = String\(student\.id\)/);
  assert.doesNotMatch(
    appSource.slice(appSource.indexOf('if (\n    state.user.role === "trainer"'), appSource.indexOf('if (requested === "attendance")')),
    /\n\s*"students",/,
  );
});

test("frontend only exposes academic write actions to their permitted roles", () => {
  assert.match(appSource, /const operatorManaged = \[/);
  assert.match(appSource, /if \(role === "admin"\) return !operatorManaged\.includes\(page\);/);
  assert.match(appSource, /if \(role === "trainer"\) return false;/);
  assert.match(appSource, /if \(role === "trainer"\) return \["attendance", "results"\]\.includes\(page\);/);
  assert.match(appSource, /return !\["users", "attendance", "results"\]\.includes\(page\);/);
  assert.equal(
    appSource.match(/!\["users", "attendance", "results"\]\.includes\(page\)/g)?.length,
    2,
  );
  assert.match(appSource, /options: \["pending", "confirmed", "cancelled", "completed", "deserted"\]/);
  assert.match(appSource, /page === "enrollments" && field\.name === "status" && !existing/);
});

test("assessment module selector refreshes after its enabled state is updated", () => {
  const assessmentForm = appSource.slice(
    appSource.lastIndexOf('if (page === "assessments")'),
  );
  assert.match(
    assessmentForm,
    /moduleSelect\.disabled = curriculum\.data\.length === 0;\s*moduleSelect\.__searchableSelect\?\.refresh\(\);/,
  );
});

test("large relation selects use the reusable searchable select behavior", () => {
  assert.match(appSource, /import \{ SearchableSelect \} from "\.\/searchable-select\.js"/);
  assert.ok(appSource.includes('select[data-relation]:not([data-relation=""])'));
  assert.match(searchableSelectSource, /class SearchableSelect/);
  assert.match(searchableSelectSource, /Nenhum resultado encontrado/);
  assert.match(searchableSelectSource, /ArrowDown/);
  assert.match(searchableSelectSource, /ArrowUp/);
  assert.match(searchableSelectSource, /event\.key === "Enter"/);
  assert.match(searchableSelectSource, /event\.key === "Escape"/);
  assert.match(appSource, /initSearchableSelects\(dialog\)/);
});

test("large relation options use bounded debounced server search", () => {
  assert.match(appSource, /remoteRelationEndpoints = new Set/);
  assert.match(appSource, /query: \{ search, limit: 100, offset: 0, active_only: true \}/);
  assert.match(searchableSelectSource, /replaceRemoteOptions\(result\.options, query\)/);
  assert.match(searchableSelectSource, /setTimeout\(\(\) => void search\(\), 250\)/);
  assert.match(searchableSelectSource, /sequence !== this\.searchSequence/);
  assert.match(searchableSelectSource, /A pesquisar opções/);
  assert.match(searchableSelectSource, /Tentar novamente/);
  assert.match(searchableSelectSource, /A mostrar \$\{matches\.length\} de \$\{this\.remoteTotal\}/);
});

test("searchable dropdowns open upward when a dialog clips the space below", () => {
  assert.match(searchableSelectSource, /positionList\(\)/);
  assert.match(searchableSelectSource, /spaceBelow < desiredHeight && spaceAbove > spaceBelow/);
  assert.match(searchableSelectSource, /this\.list\.style\.maxHeight = `\$\{availableSpace\}px`/);
  assert.match(stylesSource, /\.searchable-select-list\.opens-up\s*\{[^}]*bottom:\s*calc\(100% \+ 4px\)/s);
});

test("wide tables stay inside the main content area on desktop", () => {
  assert.match(stylesSource, /\.main-shell\s*\{[^}]*min-width:\s*0/s);
  assert.match(stylesSource, /\.table-wrap\s*\{[^}]*overflow-x:\s*auto/s);
  assert.match(appSource, /<th scope="col" aria-label="Ações"><\/th>/);
  assert.doesNotMatch(appSource, /<th scope="col"><span class="sr-only">Ações<\/span><\/th>/);
});

test("trainer assignment deletion opens the lesson transfer workflow", () => {
  assert.match(appSource, /if \(page === "trainer-assignments"\) \{\s*await openTrainerAssignmentTransfer\(page, record\);/);
  assert.match(appSource, /transfer-options/);
  assert.match(appSource, /Transferir e eliminar atribuição/);
  assert.match(appSource, /Presenças e avaliações serão preservadas/);
  assert.match(appSource, /\/\$\{definition\.endpoint\}\/\$\{assignmentKey\}\/transfer/);
});

test("attendance links to an existing session without exposing session management", () => {
  assert.match(appSource, /label: "Sessão existente",\s+type: "relation",\s+endpoint: "lessons",\s+display: \["title", "course_name", "class_name", "starts_at"\]/);
  assert.match(appSource, /columns:\s*\[\s*\["lesson_label", "Sessão"\]/);
  assert.doesNotMatch(appSource, /Sessão \(ID\)|display: \["id"\]/);
  assert.match(appSource, /Registe presenças para uma sessão existente/);
});

test("attendance corrections require justification and show immutable history", () => {
  assert.match(appSource, /const editable = payload\.lesson\.can_edit === true/);
  assert.match(appSource, /data-expected-updated-at=/);
  assert.match(appSource, /Justificação da correção \(obrigatória ao alterar presenças\)/);
  assert.match(appSource, /historyMarkup = payload\.history\.length/);
  assert.match(appSource, /expected_updated_at: select\.dataset\.expectedUpdatedAt \|\| null/);
  assert.match(appSource, /if \(hasCorrections && !reason\)/);
  assert.match(appSource, /query: \{ limit: 100, offset: 0, status: "confirmed" \}/);
});

test("course forms support curriculum editing and ordered module presentation", () => {
  assert.match(appSource, /Plano curricular/);
  assert.match(appSource, /data-add-curriculum-module/);
  assert.match(appSource, /data-module-action="up"/);
  assert.match(appSource, /data-module-action="down"/);
  assert.match(appSource, /data-module-action="remove"/);
  for (const field of [
    "name",
    "description",
    "theory_hours",
    "practice_hours",
    "contents",
  ]) {
    assert.match(appSource, new RegExp(`data-module-field="${field}"`));
  }
  assert.match(appSource, /at least one module|pelo menos um módulo/i);
  assert.match(appSource, /curriculumModules = \[emptyCurriculumModule\(\)\]/);
  assert.doesNotMatch(appSource, /curriculumModules\.length >= 500|500 módulos/);
  assert.match(appSource, /if \(existing\) \{\s*path \+= `\/\$\{record\.id\}`;/);
  assert.match(appSource, /const displayName =\s+page === "trainer-assignments"/);
  assert.doesNotMatch(appSource, /columns:\s*\[\[[^\n]*_id/);
});

test("records with history expose archive and deactivate actions", () => {
  for (const [page, field] of [
    ["courses", "is_active"],
    ["classes", "is_archived"],
    ["trainers", "is_active"],
    ["students", "is_active"],
  ]) {
    assert.match(appSource, new RegExp(`name: "${field}"`), `${page} has a lifecycle field`);
  }
  assert.match(appSource, /data-action="toggle-lifecycle"/);
  assert.match(appSource, /body: \{ \[field\]: nextValue \}/);
});

test("lifecycle state is not presented as active when the schema does not support it", () => {
  assert.match(appSource, /function displayCell\(value, key, lifecycleSupported = true\)/);
  assert.match(appSource, /return "Não disponível";/);
  assert.match(appSource, /row\.lifecycle_supported === undefined \|\|\s*flagEnabled\(row\.lifecycle_supported\)/);
  assert.match(appSource, /displayCell\(row\[key\], key, lifecycleSupported\)/);
});

test("lifecycle actions are bound independently of delete buttons", () => {
  const deleteActions = appSource.indexOf(
    'target.querySelectorAll("[data-action=delete]")',
  );
  const lifecycleActions = appSource.indexOf(
    'target\n    .querySelectorAll("[data-action=toggle-lifecycle]")',
  );

  assert.notEqual(deleteActions, -1);
  assert.ok(lifecycleActions > deleteActions);
  assert.doesNotMatch(
    appSource.slice(deleteActions, lifecycleActions),
    /toggle-lifecycle/,
  );
});

test("gradebook actions are bound independently of edit permissions", () => {
  const editActions = appSource.indexOf(
    'target.querySelectorAll("[data-action=edit]")',
  );
  const gradebookActions = appSource.indexOf(
    'target.querySelectorAll("[data-action=gradebook]")',
  );

  assert.notEqual(editActions, -1);
  assert.ok(gradebookActions > editActions);
  assert.doesNotMatch(
    appSource.slice(editActions, gradebookActions),
    /data-action=gradebook/,
  );
  assert.match(appSource.slice(gradebookActions), /openGradebook\(record\.id\)/);
});

test("session creation never submits an empty module identifier", () => {
  assert.match(appSource, /if \(!moduleSelect\.value\) \{/);
  assert.match(appSource, /Configure o plano em Cursos antes de criar sessões/);
  assert.match(appSource, /module_id: moduleSelect\.value/);
});

test("inactive resources are filtered from new relation options", () => {
  assert.match(appSource, /active_only: true/);
  assert.match(appSource, /function relationUnavailable\(record\)/);
  assert.match(appSource, /inativo; relação atual/);
});
