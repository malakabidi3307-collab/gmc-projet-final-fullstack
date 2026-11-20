import { Router } from "express";
import { create, getOne, list, remove, saveGrades, update } from "../controllers/evaluations.controller.js";
import { authenticate, requireRole } from "../middlewares/authenticate.js";

const router = Router();

// Administrateurs et formateurs uniquement (le perimetre du formateur est applique par le service).
router.use(authenticate, requireRole("ADMIN", "TRAINER"));

router.get("/", list);
router.get("/:id", getOne);
router.put("/:id/grades", saveGrades);

// Gestion des evaluations : administrateurs uniquement.
router.post("/", requireRole("ADMIN"), create);
router.patch("/:id", requireRole("ADMIN"), update);
router.delete("/:id", requireRole("ADMIN"), remove);

export default router;