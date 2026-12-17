import { expect, test } from "@playwright/test";
import { USERS } from "./support/fixtures";
import { RUN, choose, loginUi, localDateTime, origin } from "./support/helpers";

// Parcours metier complet, de la creation de la formation a la consultation des resultats.
// Les etapes sont ordonnees (serial) : chacune s'appuie sur les donnees creees par la precedente, dans une base dediee.
const COURSE = `Formation E2E ${RUN}`;
const EVALUATION = `Evaluation E2E ${RUN}`;
const LOCATION = `Salle E2E ${RUN}`;

test.describe.serial("parcours metier : Admin -> Formateur -> Apprenant", () => {
  test("Admin cree une formation publiee et la retrouve apres actualisation", async ({ page }) => {
    await loginUi(page, "admin");
    await page.goto(`${origin("admin")}/formations/nouvelle`);
    await page.locator("#name").fill(COURSE);
    await page.locator("#category").fill("Qualite E2E");
    await page.locator("#hours").fill("24");
    await page.locator("#modules").fill("Introduction\nMise en pratique"); // une formation publiee exige au moins un module
    await choose(page, page.locator("#trainer"), USERS.trainer.name);
    await choose(page, page.locator("#status"), "Publiée");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page).toHaveURL(/\/formations$/);
    await expect(page.getByRole("row", { name: new RegExp(COURSE) })).toContainText("Publiée");
    await page.reload();
    await expect(page.getByRole("row", { name: new RegExp(COURSE) })).toBeVisible();
  });

  test("Admin cree une session et affecte le formateur", async ({ page }) => {
    await loginUi(page, "admin");
    await page.goto(`${origin("admin")}/sessions`);
    await page.getByRole("button", { name: "Nouvelle session" }).click();
    const dialog = page.getByRole("dialog");
    await choose(page, dialog.locator("#course"), COURSE);
    await choose(page, dialog.locator("#trainer"), USERS.trainer.name);
    // La session est en cours (debut passe, fin a venir) : visible dans le planning de la semaine ET ouverte aux presences.
    await dialog.locator("#start").fill(localDateTime(-60));
    await dialog.locator("#end").fill(localDateTime(60));
    await dialog.locator("#location").fill(LOCATION);
    await dialog.locator("#capacity").fill("12");
    await dialog.getByRole("button", { name: "Créer la session" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("row", { name: new RegExp(LOCATION) })).toContainText(USERS.trainer.name);
  });

  test("Admin inscrit l'apprenant puis confirme l'inscription", async ({ page }) => {
    await loginUi(page, "admin");
    await page.goto(`${origin("admin")}/inscriptions`);
    await page.getByRole("button", { name: "Nouvelle inscription" }).click();
    const dialog = page.getByRole("dialog");
    await choose(page, dialog.locator("#student"), new RegExp(USERS.learner.email));
    await choose(page, dialog.locator("#course"), COURSE);
    await dialog.getByRole("button", { name: "Inscrire" }).click();
    await expect(dialog).toBeHidden();
    const row = page.getByRole("row", { name: new RegExp(`${USERS.learner.name}.*${COURSE}`) });
    await expect(row).toContainText("En attente");
    await row.getByRole("button", { name: "Confirmer" }).click();
    await expect(row).toContainText("Confirmée");
    await page.reload();
    await expect(page.getByRole("row", { name: new RegExp(`${USERS.learner.name}.*${COURSE}`) })).toContainText("Confirmée");
  });

  test("Apprenant : formation, planning et notification d'inscription", async ({ page }) => {
    await loginUi(page, "learner");
    await page.goto(`${origin("web")}/formations`);
    const card = page.locator("div", { hasText: COURSE }).filter({ hasText: "Formateur :" }).last();
    await expect(card).toContainText(USERS.trainer.name);
    await expect(card).not.toContainText("en attente de confirmation");
    await page.goto(`${origin("web")}/planning`);
    // Une session a cheval sur minuit s'affiche en deux segments : au moins un doit etre visible.
    await expect(page.getByRole("article", { name: new RegExp(`^${COURSE}, `) }).first()).toBeVisible();
    await page.goto(`${origin("web")}/notifications`);
    await expect(page.getByText("Inscription confirmée")).toBeVisible();
  });

  test("Formateur : formation, sessions, emploi du temps et notification d'affectation", async ({ page }) => {
    await loginUi(page, "trainer");
    await page.goto(`${origin("web")}/formations`);
    await expect(page.getByText(COURSE)).toBeVisible();
    await page.goto(`${origin("web")}/sessions`);
    await expect(page.getByRole("row", { name: new RegExp(LOCATION) })).toBeVisible();
    await page.goto(`${origin("web")}/emploi-du-temps`);
    // Une session a cheval sur minuit s'affiche en deux segments : au moins un doit etre visible.
    await expect(page.getByRole("article", { name: new RegExp(`^${COURSE}, `) }).first()).toBeVisible();
    await page.goto(`${origin("web")}/notifications`);
    await expect(page.getByText("Nouvelle affectation à une session").first()).toBeVisible();
  });

  test("Formateur saisit les presences, persistantes apres actualisation", async ({ page }) => {
    await loginUi(page, "trainer");
    await page.goto(`${origin("web")}/presences`);
    await expect(page.getByLabel("Session")).toContainText(COURSE);
    const row = page.getByRole("group", { name: `Présence de ${USERS.learner.name}` });
    await row.getByRole("button", { name: "En retard" }).click();
    await page.getByRole("button", { name: "Valider les présences" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Valider" }).click();
    await expect(page.getByText("Présences enregistrées.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("group", { name: `Présence de ${USERS.learner.name}` }).getByRole("button", { name: "En retard" })).toHaveAttribute("aria-pressed", "true");
  });

  test("Admin cree une evaluation pour la formation", async ({ page }) => {
    await loginUi(page, "admin");
    await page.goto(`${origin("admin")}/evaluations`);
    await page.getByRole("button", { name: "Nouvelle évaluation" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("#title").fill(EVALUATION);
    await choose(page, dialog.locator("#course"), COURSE);
    await dialog.locator("#max").fill("20");
    await dialog.getByRole("button", { name: "Créer l'évaluation" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("row", { name: new RegExp(EVALUATION) })).toBeVisible();
  });

  test("Formateur saisit la note, l'apprenant la consulte avec sa progression", async ({ page, browser }) => {
    await loginUi(page, "trainer");
    await page.goto(`${origin("web")}/evaluations`);
    await page.getByRole("row", { name: new RegExp(EVALUATION) }).getByRole("button", { name: "Saisir les notes" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(`Note de ${USERS.learner.name}`).fill("16");
    await choose(page, dialog.getByLabel(`Statut de ${USERS.learner.name}`), "Validée");
    await dialog.getByRole("button", { name: /^Enregistrer/ }).click();
    await expect(dialog).toBeHidden();
    await page.reload();
    await expect(page.getByRole("row", { name: new RegExp(EVALUATION) })).toContainText("16");

    const learnerContext = await browser.newContext();
    const learner = await learnerContext.newPage();
    await loginUi(learner, "learner");
    await learner.goto(`${origin("web")}/resultats`);
    await expect(learner.getByRole("row", { name: new RegExp(EVALUATION) })).toContainText("16 / 20");
    await expect(learner.getByRole("row", { name: new RegExp(EVALUATION) })).toContainText("Validée");
    await learner.goto(`${origin("web")}/progression`);
    await expect(learner.getByText(COURSE)).toBeVisible();
    await expect(learner.getByText(/Présence : \d+ %/)).toBeVisible();
    await learner.goto(`${origin("web")}/notifications`);
    await expect(learner.getByText("Nouvelle évaluation").first()).toBeVisible();
    await expect(learner.getByText("Note disponible").first()).toBeVisible();
    await learner.goto(`${origin("web")}/dashboard`);
    await expect(learner.getByText(`Bonjour ${USERS.learner.name}`)).toBeVisible();
    await learnerContext.close();
  });

  test("Apprenant : lecture des notifications (non lues -> lues)", async ({ page }) => {
    await loginUi(page, "learner");
    await page.goto(`${origin("web")}/notifications`);
    await expect(page.getByText(/\d+ non lue/)).toBeVisible();
    await page.getByRole("button", { name: "Tout marquer comme lu" }).click();
    await expect(page.getByText("0 non lue")).toBeVisible();
    await page.reload();
    await expect(page.getByText("0 non lue")).toBeVisible();
    await page.getByRole("button", { name: "Non lues" }).click();
    await expect(page.getByText("Aucune notification non lue")).toBeVisible();
  });
});
