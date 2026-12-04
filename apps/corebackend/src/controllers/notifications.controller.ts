import type { RequestHandler } from "express";
import { actorOf } from "../lib/actor.js";
import * as notificationsService from "../services/notifications.service.js";
import { listNotificationsQuerySchema, updateNotificationSchema } from "../validators/notifications.validators.js";

export const list: RequestHandler = async (req, res) => {
  const query = listNotificationsQuerySchema.parse(req.query);
  res.status(200).json(await notificationsService.listNotifications(actorOf(req), query));
};

export const update: RequestHandler = async (req, res) => {
  const input = updateNotificationSchema.parse(req.body);
  const notification = await notificationsService.setNotificationRead(actorOf(req), String(req.params.id), input.read);
  res.status(200).json({ notification });
};

export const markAllRead: RequestHandler = async (req, res) => {
  res.status(200).json(await notificationsService.markAllNotificationsRead(actorOf(req)));
};
