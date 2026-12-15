import mongoose from 'mongoose';

/**
 * Validates that req.params.id is a valid MongoDB ObjectId.
 */
export function validateObjectId(paramName = 'id') {
  return (req, res, next) => {
    const id = req.params[paramName];
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_ID',
          message: `Invalid ID parameter "${id}": Must be a 24-character hexadecimal ObjectId string.`
        }
      });
    }
    next();
  };
}
