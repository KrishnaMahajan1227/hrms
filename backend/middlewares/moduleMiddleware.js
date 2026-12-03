// backend/middlewares/moduleMiddleware.js

const aliases = {
  PerformanceManager: ['PerformanceTeamReviews'],
};

function moduleMiddleware(required = []) {
  return (req, res, next) => {
    try {
      const mods = Array.isArray(req.user?.modules) ? req.user.modules : [];

      // If no modules required, let it pass
      if (!required.length) return next();

      const ok = required.every((m) => mods.includes(m) || aliases[m]?.some(alias => mods.includes(alias)));
      if (!ok) {
        // Helpful message without leaking sensitive info
        return res.status(403).json({
          message: 'Unauthorized module access',
          required,
          have: mods,
        });
      }

      next();
    } catch (err) {
      // Fail safe → treat as unauthorized if something unexpected happens
      return res.status(403).json({ message: 'Unauthorized module access' });
    }
  };
}

// Support both import styles:
//   const moduleMiddleware = require('...');
//   const { moduleMiddleware } = require('...');
module.exports = moduleMiddleware;
module.exports.moduleMiddleware = moduleMiddleware;
