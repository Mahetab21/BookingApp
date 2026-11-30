// Compatibility entry point for an existing node --watch src/index.js session.
const { app, start } = require('../dist/app.controller.js');

if (require.main === module) start();
module.exports = app;
