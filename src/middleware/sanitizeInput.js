import mongoose from "mongoose";

const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const isUnsafeKey = (key) =>
  key.startsWith("$") || key.includes(".") || PROTOTYPE_KEYS.has(key);

/**
 * Recursively strips MongoDB operator keys ($...), dot-notation keys,
 * and prototype-pollution keys from objects/arrays in-place.
 */
export const sanitizeValue = (value) => {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (Buffer.isBuffer(value) || value instanceof Date) {
    return value;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      sanitizeValue(value[i]);
    }
    return value;
  }

  for (const key of Object.keys(value)) {
    if (isUnsafeKey(key)) {
      delete value[key];
      continue;
    }
    sanitizeValue(value[key]);
  }

  return value;
};

/**
 * Express middleware to sanitize req.body, req.params, and req.query
 * against NoSQL operator injection and prototype pollution.
 */
export const sanitizeInput = (req, _res, next) => {
  if (req.body && typeof req.body === "object") {
    sanitizeValue(req.body);
  }
  if (req.params && typeof req.params === "object") {
    sanitizeValue(req.params);
  }
  const query = req.query;
  if (query && typeof query === "object") {
    sanitizeValue(query);
    Object.defineProperty(req, "query", {
      value: query,
      configurable: true,
      writable: true,
    });
  }
  next();
};

/**
 * Validates that a value is a non-empty string representing a valid MongoDB ObjectId.
 */
export const isValidObjectId = (id) =>
  typeof id === "string" && mongoose.Types.ObjectId.isValid(id);

/**
 * Escapes RegExp special characters from user-supplied strings before
 * constructing a RegExp to prevent ReDoS and regex injection.
 */
export const escapeRegex = (str) =>
  String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
