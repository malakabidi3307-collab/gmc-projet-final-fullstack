import type { RequestHandler } from "express";
import { attendanceReport } from "../services/reports.service.js";

export const attendance: RequestHandler = async (_req, res) => {
  res.status(200).json({ data: await attendanceReport() });
};
