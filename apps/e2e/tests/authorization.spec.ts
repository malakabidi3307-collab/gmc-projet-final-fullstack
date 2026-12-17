import { expect, test, type APIRequestContext } from "@playwright/test";
import { OTHER, USERS } from "./support/fixtures";
import { anonymous, apiAs, db, idOf, origin } from "./support/helpers";

// Refus des acces et operations non autorises, au niveau HTTP reel (BFF Next.js puis API Express).
// Le controle des permissions est celui du BACKEND : ces tests le prouvent, ils ne remplacent pas le backend par le frontend.
const bff = "/api/backend";
let otherCourse = "", otherSession = "", otherEvaluation = "", otherEnrollment = "", otherNotification = "";

test.beforeAll(async () => {
  otherCourse = await idOf("courses", "name", OTHER.course);
  otherEvaluation = await idOf("evaluations", "title", OTHER.evaluation);
  const ids = await db(async (c) => {
    const s = await c.query(`SELECT id FROM training_sessions WHERE "courseId"=$1`, [otherCourse]);
    const e = await c.query(`SELECT id FROM enrollments WHERE "courseId"=$1`, [otherCourse]);
    const uid = (await c.query(`SELECT id FROM users WHERE email=$1`, [USERS.learnerOther.email])).rows[0].id as string;
    await c.query(`INSERT INTO notifications (id, "userId", title, body) VALUES ('e2e-notification-autre', $1, 'Notification privee E2E', 'Ne doit jamais etre visible par un autre utilisateur') ON CONFLICT (id) DO NOTHING`, [uid]);
    return { session: s.rows[0].id as string, enrollment: e.rows[0].id as string };
  });
  otherSession = ids.session;
  otherEnrollment = ids.enrollment;
  otherNotification = "e2e-notification-autre";
});

const body = (r: { json(): Promise<unknown> }) => r.json() as Promise<{ error?: { code?: string } }>;

test.describe("sans authentification", () => {
  test("toutes les routes donnees repondent 401", async ({ playwright }) => {
    const web = await anonymous(playwright, "web");
    for (const path of [`${bff}/courses`, `${bff}/training-sessions`, `${bff}/enrollments`, `${bff}/evaluations`, `${bff}/notifications`, `${bff}/me/dashboard`, "/api/auth/profile"]) {
      expect((await web.get(path)).status(), path).toBe(401);
    }
    const api = await playwright.request.newContext({ baseURL: origin("backend"), extraHTTPHeaders: { Origin: origin("admin") } });
    for (const path of ["/api/users", "/api/admin/dashboard", "/api/courses", "/api/evaluations"]) {
      expect((await api.get(path)).status(), path).toBe(401);
    }
  });
});

test.describe("liste blanche du BFF Web", () => {
  test("les operations hors perimetre Web ne sont jamais relayees (404)", async ({ playwright }) => {
    const learner = await apiAs(playwright, "learner");
    const trainer = await apiAs(playwright, "trainer");
    for (const ctx of [learner, trainer]) {
      expect((await ctx.get(`${bff}/users`)).status()).toBe(404);
      expect((await ctx.get(`${bff}/admin/dashboard`)).status()).toBe(404);
      expect((await ctx.get(`${bff}/settings`)).status()).toBe(404);
      expect((await ctx.post(`${bff}/courses`, { data: { name: "x" } })).status()).toBe(404);
      expect((await ctx.delete(`${bff}/courses/${otherCourse}`)).status()).toBe(404);
      expect((await ctx.patch(`${bff}/courses/${otherCourse}`, { data: { name: "x" } })).status()).toBe(404);
      expect((await ctx.get(`${bff}/courses/..%2Fusers`)).status()).toBe(404);
      expect((await ctx.post(`${bff}/auth/change-password`, { data: {} })).status()).toBe(404);
    }
  });
});

test.describe("CSRF : origine des requetes", () => {
  test("une ecriture sans origine de confiance est refusee (BFF et backend)", async ({ playwright }) => {
    const learner = await apiAs(playwright, "learner");
    for (const bad of ["https://evil.example", "http://localhost:3101"]) {
      const res = await learner.post(`${bff}/notifications/read-all`, { headers: { Origin: bad } });
      expect(res.status(), `Origin ${bad}`).toBe(403);
    }
    const noOrigin = await playwright.request.newContext({ baseURL: origin("web"), storageState: await learner.storageState() });
    expect((await noOrigin.post(`${bff}/notifications/read-all`)).status()).toBe(403);
    expect((await noOrigin.post("/api/auth/logout")).status()).toBe(403);

    const api = await playwright.request.newContext({ baseURL: origin("backend"), extraHTTPHeaders: { Origin: "https://evil.example" } });
    const res = await api.post("/api/auth/login", { data: { email: USERS.learner.email, password: USERS.learner.password, client: "web" } });
    expect(res.status()).toBe(403);
    expect((await body(res)).error?.code).toBe("ORIGIN_NOT_ALLOWED");
  });
});

test.describe("RBAC cote serveur", () => {
  let learner: APIRequestContext, trainer: APIRequestContext;
  test.beforeAll(async ({ playwright }) => {
    learner = await apiAs(playwright, "learner");
    trainer = await apiAs(playwright, "trainer");
  });

  test("l'apprenant n'accede pas aux fonctions du formateur", async () => {
    expect((await learner.get(`${bff}/evaluations`)).status()).toBe(403);
    expect((await learner.get(`${bff}/training-sessions/${otherSession}/attendance`)).status()).toBe(403);
    expect((await learner.put(`${bff}/training-sessions/${otherSession}/attendance`, { data: { records: [] } })).status()).toBe(403);
    expect((await learner.put(`${bff}/evaluations/${otherEvaluation}/grades`, { data: { grades: [] } })).status()).toBe(403);
  });

  test("le formateur n'accede pas aux fonctions de l'apprenant ni n'annule d'inscription", async () => {
    expect((await trainer.get(`${bff}/me/progress`)).status()).toBe(403);
    expect((await trainer.get(`${bff}/me/results`)).status()).toBe(403);
    expect((await trainer.post(`${bff}/enrollments/${otherEnrollment}/cancel`)).status()).toBe(403);
  });
});

test.describe("IDOR : ressources d'un autre utilisateur", () => {
  test("un formateur non responsable ne voit ni ne modifie la formation d'un autre", async ({ playwright }) => {
    const trainer = await apiAs(playwright, "trainer");
    expect((await trainer.get(`${bff}/courses/${otherCourse}`)).status()).toBe(404);
    expect((await trainer.get(`${bff}/training-sessions/${otherSession}/attendance`)).status()).toBe(404);
    const put = await trainer.put(`${bff}/training-sessions/${otherSession}/attendance`, { data: { records: [{ studentId: "x", status: "PRESENT" }] } });
    expect([400, 404]).toContain(put.status());
    expect((await trainer.get(`${bff}/evaluations/${otherEvaluation}`)).status()).toBe(404);
    const grade = await trainer.put(`${bff}/evaluations/${otherEvaluation}/grades`, { data: { grades: [] } });
    expect([400, 404]).toContain(grade.status());
    const listed = JSON.stringify(await (await trainer.get(`${bff}/courses`)).json());
    expect(listed).not.toContain(OTHER.course);
  });

  test("un apprenant ne voit pas ni n'annule l'inscription d'un autre, ni ses notifications", async ({ playwright }) => {
    const learner = await apiAs(playwright, "learner");
    expect((await learner.get(`${bff}/courses/${otherCourse}`)).status()).toBe(404);
    expect((await learner.get(`${bff}/enrollments/${otherEnrollment}`)).status()).toBe(404);
    expect((await learner.post(`${bff}/enrollments/${otherEnrollment}/cancel`)).status()).toBe(404);
    expect((await learner.patch(`${bff}/notifications/${otherNotification}`, { data: { read: true } })).status()).toBe(404);
    expect(JSON.stringify(await (await learner.get(`${bff}/notifications`)).json())).not.toContain("Notification privee E2E");
    expect(JSON.stringify(await (await learner.get(`${bff}/enrollments`)).json())).not.toContain(otherEnrollment);
    const still = await db(async (c) => (await c.query(`SELECT status, (SELECT read FROM notifications WHERE id=$2) AS read FROM enrollments WHERE id=$1`, [otherEnrollment, otherNotification])).rows[0]);
    expect(still).toEqual({ status: "CONFIRMED", read: false });
  });
});

test.describe("mass assignment et validation des entrees", () => {
  test("le profil refuse role, statut et champs inconnus ; le role en base ne change pas", async ({ playwright }) => {
    const learner = await apiAs(playwright, "learnerOther");
    for (const extra of [{ role: "ADMIN" }, { status: "ACTIVE" }, { tokenVersion: 99 }, { id: "autre" }, { passwordHash: "x" }]) {
      const res = await learner.patch("/api/auth/profile", { data: { phone: "0102030405", ...extra } });
      expect(res.status(), JSON.stringify(extra)).toBe(400);
    }
    const role = await db(async (c) => (await c.query(`SELECT role FROM users WHERE email=$1`, [USERS.learnerOther.email])).rows[0].role as string);
    expect(role).toBe("LEARNER");
  });

  test("corps invalide ou trop volumineux : erreur propre, sans detail interne", async ({ playwright }) => {
    const api = await playwright.request.newContext({ baseURL: origin("backend"), extraHTTPHeaders: { Origin: origin("web"), "Content-Type": "application/json" } });
    const invalid = await api.post("/api/auth/login", { data: "{pas du json" });
    expect(invalid.status()).toBe(400);
    expect((await body(invalid)).error?.code).toBe("INVALID_JSON");
    const big = await api.post("/api/auth/login", { data: JSON.stringify({ email: "a@b.co", password: "x".repeat(200_000), client: "web" }) });
    expect(big.status()).toBe(413);
    const wrongShape = await api.post("/api/auth/login", { data: JSON.stringify({ email: "pas-un-email", password: "x", client: "web" }) });
    expect(wrongShape.status()).toBe(400);
    for (const r of [invalid, big, wrongShape]) {
      const text = await r.text();
      expect(text).not.toMatch(/node_modules|\.ts:\d+|at\s+\S+\s+\(|prisma|stack/i);
    }
  });

  test("les reponses n'exposent jamais de secret", async ({ playwright }) => {
    const learner = await apiAs(playwright, "learner");
    for (const path of ["/api/auth/profile", `${bff}/me/dashboard`, `${bff}/courses`, `${bff}/notifications`]) {
      const text = await (await learner.get(path)).text();
      expect(text, path).not.toMatch(/passwordHash|tokenVersion|refreshToken|failedLoginCount|lockedUntil|\$argon2/i);
    }
  });
});
