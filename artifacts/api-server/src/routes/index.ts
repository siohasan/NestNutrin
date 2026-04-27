import { Router, type IRouter } from "express";
import healthRouter from "./health";
import profileRouter from "./profile";
import householdRouter from "./household";
import kitchenRouter from "./kitchen";
import mealplansRouter from "./mealplans";
import provisionRouter from "./provision";
import recipesRouter from "./recipes";
import productsRouter from "./products";
import adminRouter from "./admin";
import passkeyRouter from "./passkey";

const router: IRouter = Router();

router.use(healthRouter);
router.use(profileRouter);
router.use(householdRouter);
router.use(kitchenRouter);
router.use(mealplansRouter);
router.use(provisionRouter);
router.use(recipesRouter);
router.use(productsRouter);
router.use(adminRouter);
router.use(passkeyRouter);

export default router;
