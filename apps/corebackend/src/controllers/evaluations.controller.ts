import type { Request, RequestHandler } from "express";
import { AppError } from "../errors/app-error.js";
import type { AuthUser } from "../middlewares/authenticate.js";
import * as evaluationsService from "../services/evaluations.service.js";
import {
  createEvaluationSchema,
  listEvaluationsQuerySchema,
  saveGradesSchema,
  updateEvaluationSchema,
} from "../validators/evaluations.validators.js";

function actorOf(req: Request): AuthUser {
  if (!req.user) {
    throw new AppError(401, "UNAUTHENTICATED", "Authentification requise.");
  }
  return req.user;
}

export const list: RequestHandler = async (req, res) => {
  const query = listEvaluationsQuerySchema.parse(req.query);
  res.status(200).json(await evaluationsService.listEvaluations(actorOf(req), query));
};

export const getOne: RequestHandler = async (req, res) => {
  res.status(200).json(await evaluationsService.getEvaluation(actorOf(req), String(req.params.id)));
};

export const create: RequestHandler = async (req, res) => {
  const input = createEvaluationSchema.parse(req.body);
  res.status(201).json({ evaluation: await evaluationsService.createEvaluation(input) });
};

export const update: RequestHandler = async (req, res) => {
  const input = updateEvaluationSchema.parse(req.body);
  res.status(200).json({ evaluation: await evaluationsService.updateEvaluation(String(req.params.id), input) });
};

export const remove: RequestHandler = async (req, res) => {
  await evaluationsService.deleteEvaluation(String(req.params.id));
  res.status(204).end();
};

export const saveGrades: RequestHandler = async (req, res) => {
  const input = saveGradesSchema.parse(req.body);
  res.status(200).json({ grades: await evaluationsService.saveGrades(actorOf(req), String(req.params.id), input) });
};