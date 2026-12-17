import type { RequestHandler } from "express";
import { actorOf } from "../lib/actor.js";
import * as profileService from "../services/profile.service.js";
import { updateProfileSchema } from "../validators/profile.validators.js";

export const get: RequestHandler = async (req, res) => {
  res.status(200).json({ user: await profileService.getProfile(actorOf(req)) });
};

export const update: RequestHandler = async (req, res) => {
  const input = updateProfileSchema.parse(req.body);
  res.status(200).json({ user: await profileService.updateProfile(actorOf(req), input) });
};
