import type { RequestHandler } from "express";
import { actorOf } from "../lib/actor.js";
import { getLearnerProgress, getLearnerResults, getMeDashboard } from "../services/me.service.js";

export const dashboard: RequestHandler = async (req, res) => {
  res.status(200).json(await getMeDashboard(actorOf(req)));
};

export const progress: RequestHandler = async (req, res) => {
  res.status(200).json({ data: await getLearnerProgress(actorOf(req)) });
};

export const results: RequestHandler = async (req, res) => {
  res.status(200).json({ data: await getLearnerResults(actorOf(req)) });
};
