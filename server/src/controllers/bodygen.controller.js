import { generateBody } from '../services/bodygen.service.js';

// POST /api/generate-body
export const generate = async (req, res, next) => {
  try {
    const data = await generateBody(req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
};
