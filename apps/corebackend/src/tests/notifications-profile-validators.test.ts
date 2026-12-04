import { describe, expect, it } from "vitest";
import { listNotificationsQuerySchema, updateNotificationSchema } from "../validators/notifications.validators.js";
import { updateProfileSchema } from "../validators/profile.validators.js";

describe("updateProfileSchema", () => {
  it("normalise le nom, l'e-mail et le telephone", () => {
    const result = updateProfileSchema.parse({ name: "  Malak Abidi ", email: "  MALAK@Example.COM ", phone: " 0555 12 34 56 " });
    expect(result).toEqual({ name: "Malak Abidi", email: "malak@example.com", phone: "0555 12 34 56" });
  });

  it("transforme un telephone vide ou null en null", () => {
    expect(updateProfileSchema.parse({ phone: "   " }).phone).toBeNull();
    expect(updateProfileSchema.parse({ phone: "" }).phone).toBeNull();
    expect(updateProfileSchema.parse({ phone: null }).phone).toBeNull();
  });

  it("n'impose que les champs fournis", () => {
    expect(updateProfileSchema.parse({ name: "Sara Benali" })).toEqual({ name: "Sara Benali" });
  });

  it("refuse un corps sans champ de profil, meme avec un mot de passe", () => {
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
    expect(updateProfileSchema.safeParse({ currentPassword: "x" }).success).toBe(false);
  });

  it.each(["role", "status", "tokenVersion", "passwordHash", "id"])("refuse le champ interdit %s", (field) => {
    expect(updateProfileSchema.safeParse({ name: "Sara Benali", [field]: "x" }).success).toBe(false);
  });

  it("refuse des valeurs invalides", () => {
    expect(updateProfileSchema.safeParse({ name: "A" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ email: "pas-un-email" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ phone: "0".repeat(31) }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ name: "Sara Benali", currentPassword: "" }).success).toBe(false);
  });
});

describe("schemas des notifications", () => {
  it("applique les valeurs par defaut de la liste", () => {
    expect(listNotificationsQuerySchema.parse({})).toEqual({ page: 1, pageSize: 50 });
  });

  it("convertit le filtre read en booleen", () => {
    expect(listNotificationsQuerySchema.parse({ read: "true" }).read).toBe(true);
    expect(listNotificationsQuerySchema.parse({ read: "false" }).read).toBe(false);
  });

  it("refuse des parametres de liste invalides", () => {
    for (const query of [{ read: "peut-etre" }, { page: "0" }, { pageSize: "101" }, { page: "abc" }]) {
      expect(listNotificationsQuerySchema.safeParse(query).success).toBe(false);
    }
  });

  it("n'autorise que read, booleen, dans la mise a jour", () => {
    expect(updateNotificationSchema.safeParse({ read: true }).success).toBe(true);
    for (const body of [{}, { read: "oui" }, { read: true, title: "Pirate" }, { read: true, userId: "x" }]) {
      expect(updateNotificationSchema.safeParse(body).success).toBe(false);
    }
  });
});
