import type { Request, RequestHandler } from "express";
import { AppError } from "../errors/app-error.js";
import type { AuthUser } from "../middlewares/authenticate.js";
import * as attendanceService from "../services/attendance.service.js";
import { saveAttendanceSchema } from "../validators/attendance.validators.js";

function actorOf(req: Request): AuthUser {
  if (!req.user) {
    throw new AppError(401, "UNAUTHENTICATED", "Authentification requise.");
  }
  return req.user;
}

export const get: RequestHandler = async (req, res) => {
  res.status(200).json({ data: await attendanceService.getAttendance(actorOf(req), String(req.params.id)) });
};

export const save: RequestHandler = async (req, res) => {
  const input = saveAttendanceSchema.parse(req.body);
  res.status(200).json({ data: await attendanceService.saveAttendance(actorOf(req), String(req.params.id), input) });
};