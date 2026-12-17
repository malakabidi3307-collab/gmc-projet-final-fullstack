import type { RequestHandler } from "express";
import * as settingsService from "../services/settings.service.js";
import { updateSettingsSchema } from "../validators/settings.validators.js";

export const get: RequestHandler = async (_req, res) => {
  res.status(200).json({ settings: await settingsService.getSettings() });
};

export const update: RequestHandler = async (req, res) => {
  const input = updateSettingsSchema.parse(req.body);
  res.status(200).json({ settings: await settingsService.updateSettings(input) });
};
