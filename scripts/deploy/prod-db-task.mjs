#!/usr/bin/env node
// Taches ponctuelles sur la base de PRODUCTION (Neon), lancees depuis votre poste :
//   status        etat des migrations (lecture seule)
//   create-admin  creation du premier administrateur (saisie interactive, mot de passe masque)
//   seed-demo     donnees de demonstration FICTIVES (facultatif, idempotent, aucune suppression)
// La chaine de connexion est saisie masquee, gardee en memoire du processus enfant uniquement : jamais ecrite, jamais affichee.
// Aucune reinitialisation n'existe ici : ni migrate reset, ni db push, ni suppression.
import { spawn } from "node:child_process";
import { resolve as resolvePath } from "node:path";
import { stdin, stdout } from "node:process";
import { fileURLToPath } from "node:url";
import { checkProductionDatabaseUrl } from "./lib/db-url.mjs";

// Racine du depot, deduite de l'emplacement du script (independante du dossier courant, chemins avec espaces compris).
const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));

const TASKS = {
  status: { label: "Etat des migrations (lecture seule)", args: ["--filter", "@ifag/corebackend", "exec", "prisma", "migrate", "status"], needsPassword: false },
  "create-admin": { label: "Creation du premier administrateur", args: ["--filter", "@ifag/corebackend", "create-admin"], needsPassword: false },
  "seed-demo": {
    label: "Donnees de demonstration fictives (ajout seulement)",
    args: ["--filter", "@ifag/corebackend", "exec", "tsx", "src/scripts/seed-demo.ts"],
    needsPassword: true,
  },
};

export function planFor(task) {
  const entry = TASKS[task];
  if (!entry) return null;
  return { ...entry, command: `pnpm ${entry.args.join(" ")}` };
}

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY) {
      reject(new Error("Un terminal interactif est requis."));
      return;
    }
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const finish = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          finish();
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          finish();
          reject(new Error("Operation annulee."));
          return;
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const [task, ...flags] = process.argv.slice(2);
  const plan = planFor(task);
  if (!plan) {
    console.error("Usage : node scripts/deploy/prod-db-task.mjs <status|create-admin|seed-demo> [--dry-run]");
    process.exit(2);
  }
  console.log(`Tache : ${plan.label}\nCommande : ${plan.command}`);
  if (flags.includes("--dry-run")) {
    console.log("Mode --dry-run : rien n'est execute, aucune chaine de connexion n'est demandee.");
    return;
  }

  const raw = await readHidden("Chaine de connexion Neon DIRECTE (saisie masquee) : ");
  const verdict = checkProductionDatabaseUrl(raw);
  if (!verdict.ok) {
    console.error(`Refuse : ${verdict.reason}.`);
    process.exit(1);
  }
  console.log(`Base cible : ${verdict.database} sur ${verdict.host}`);

  const env = { ...process.env, DATABASE_URL: raw.trim() };
  if (task === "seed-demo") {
    const answer = await readHidden('Ces donnees sont fictives mais creent des comptes de demonstration. Tapez SEED-DEMO-PRODUCTION pour confirmer : ');
    if (answer !== "SEED-DEMO-PRODUCTION") {
      console.error("Confirmation incorrecte : abandon.");
      process.exit(1);
    }
    const password = await readHidden("Mot de passe commun des comptes de demonstration (12 caracteres minimum, masque) : ");
    if (password.length < 12) {
      console.error("Mot de passe trop court : abandon.");
      process.exit(1);
    }
    env.IFAG_DEMO_PASSWORD = password;
    env.IFAG_ALLOW_REMOTE_DEMO_SEED = "yes";
  }

  // Windows : pnpm est un script .cmd, lance via cmd.exe sans option shell (arguments fixes, sans espace). Ailleurs : lancement direct.
  const [command, args] = process.platform === "win32" ? ["cmd.exe", ["/d", "/s", "/c", "pnpm", ...plan.args]] : ["pnpm", plan.args];
  const child = spawn(command, args, { env, cwd: REPO_ROOT, stdio: "inherit" });
  child.on("exit", (code) => process.exit(code ?? 1));
}

if (process.argv[1] && resolvePath(process.argv[1]) === resolvePath(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Erreur inattendue.");
    process.exit(1);
  });
}
