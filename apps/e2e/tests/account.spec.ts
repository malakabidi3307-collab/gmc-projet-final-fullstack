import { expect, test } from "@playwright/test";
import { USERS } from "./support/fixtures";
import { db, loginUi, logoutUi, origin } from "./support/helpers";

// Compte dedie (learnerProfile) : ces tests modifient son nom et son mot de passe.
const NEW_NAME = "Apprenant Profil Modifie";
const NEW_PASSWORD = "E2e-Nouveau-Passw0rd-2";

test.describe.serial("profil et mot de passe", () => {
  test("modification du nom, visible dans l'en-tete et conservee apres actualisation", async ({ page }) => {
    await loginUi(page, "learnerProfile");
    await page.goto(`${origin("web")}/profil`);
    await page.locator("#name").fill(NEW_NAME);
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Profil enregistré." })).toBeVisible();
    await page.reload();
    await expect(page.locator("#name")).toHaveValue(NEW_NAME);
    await expect(page.getByText(NEW_NAME).first()).toBeVisible();
    const stored = await db(async (c) => (await c.query(`SELECT name FROM users WHERE email=$1`, [USERS.learnerProfile.email])).rows[0].name as string);
    expect(stored).toBe(NEW_NAME);
  });

  test("changement d'adresse e-mail refuse sans mot de passe actuel valide", async ({ page }) => {
    await loginUi(page, "learnerProfile");
    await page.goto(`${origin("web")}/profil`);
    await page.locator("#email").fill("autre.adresse.e2e@ifag.test");
    await page.locator("#profile-current-password").fill("mot-de-passe-faux-1234");
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByRole("status").filter({ hasText: /incorrect/i })).toBeVisible();
    const email = await db(async (c) => (await c.query(`SELECT email FROM users WHERE name=$1`, [NEW_NAME])).rows[0].email as string);
    expect(email).toBe(USERS.learnerProfile.email);
  });

  test("changement de mot de passe : controles, revocation des autres sessions, nouvelle connexion", async ({ page, browser }) => {
    // Deuxieme appareil connecte avec l'ancien mot de passe.
    const otherDevice = await browser.newContext();
    const other = await otherDevice.newPage();
    await loginUi(other, "learnerProfile");

    await loginUi(page, "learnerProfile");
    await page.goto(`${origin("web")}/profil`);
    await page.getByRole("button", { name: "Changer le mot de passe" }).click();
    const dialog = page.getByRole("dialog");

    await dialog.locator("#cur").fill("mot-de-passe-faux-1234");
    await dialog.locator("#nxt").fill(NEW_PASSWORD);
    await dialog.locator("#cfm").fill(NEW_PASSWORD);
    await dialog.getByRole("button", { name: "Modifier" }).click();
    await expect(dialog.getByRole("alert")).toContainText(/incorrect/i);

    await dialog.locator("#cur").fill(USERS.learnerProfile.password);
    await dialog.locator("#cfm").fill("difference-de-confirmation-1");
    await dialog.getByRole("button", { name: "Modifier" }).click();
    await expect(dialog.getByRole("alert")).toContainText(/confirmation/i);

    await dialog.locator("#cfm").fill(NEW_PASSWORD);
    await dialog.getByRole("button", { name: "Modifier" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Mot de passe modifié." })).toBeVisible();
    // L'appareil courant reste connecte (nouvelle session ouverte par le serveur).
    await page.reload();
    await expect(page).toHaveURL(/\/profil$/);

    // L'autre appareil est deconnecte : l'ancien jeton d'acces et l'ancien refresh token sont revoques.
    await other.goto(`${origin("web")}/dashboard`);
    await expect(other).toHaveURL(/\/login$/);
    await otherDevice.close();

    await logoutUi(page);
    await loginUi(page, "learnerProfile", USERS.learnerProfile.password).catch(() => undefined);
    await expect(page).toHaveURL(/\/login$/); // l'ancien mot de passe ne fonctionne plus
    await loginUi(page, "learnerProfile", NEW_PASSWORD);
  });
});
