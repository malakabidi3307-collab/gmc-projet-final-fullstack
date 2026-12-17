import { Router } from "express";
import { list, markAllRead, update } from "../controllers/notifications.controller.js";
import { authenticate } from "../middlewares/authenticate.js";

const router = Router();

// Tous les roles connectes : le perimetre (leurs seules notifications) est applique par le service.
router.use(authenticate);

router.get("/", list);
router.post("/read-all", markAllRead);
router.patch("/:id", update);

export default router;
