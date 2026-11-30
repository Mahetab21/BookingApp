import { app, start } from './app.controller';

if (require.main === module) {
  start();
}

export = app;
