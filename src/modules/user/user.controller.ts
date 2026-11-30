import { Router } from 'express';
import * as userService from './user.service';
import { registerSchema, loginSchema, updateProfileSchema } from './user.validation';
import { Validation } from '../../middleware/validation';
import { Authentication } from '../../middleware/Authentication';

const userRouter = Router();

userRouter.post('/auth/register', Validation(registerSchema), userService.register);
userRouter.post('/auth/login', Validation(loginSchema), userService.login);
userRouter.post('/auth/refresh', userService.refresh);
userRouter.post('/auth/logout', userService.logout);
userRouter.get('/me', Authentication, userService.getProfile);
userRouter.patch('/me', Authentication, Validation(updateProfileSchema), userService.updateProfile);

export = userRouter;
