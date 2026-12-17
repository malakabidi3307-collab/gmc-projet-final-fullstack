import { Router } from "express";
import { get, update } from "../controllers/profile.controller.js";
import { authenticate } from "../middlewares/authenticate.js";

const router = Router();

// Tous les roles connectes ; chacun n'accede qu'a son propre profil.
router.use(authenticate);

router.get("/", get);
router.patch("/", update);

export default router;
