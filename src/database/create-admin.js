import bcrypt from "bcrypt";
import { config } from "../config/env.js";
import { createDatabasePool } from "./pool.js";
import { createAuthService } from "../services/auth.service.js";
import { initialAdminSchema } from "../validators/auth.validator.js";

const parsed = initialAdminSchema.safeParse({
  email: process.env.INITIAL_ADMIN_EMAIL,
  password: process.env.INITIAL_ADMIN_PASSWORD,
});

if (!parsed.success) {
  console.error(
    "Set INITIAL_ADMIN_EMAIL and a password of 12-72 UTF-8 bytes through the environment.",
  );
  process.exitCode = 1;
} else {
  const pool = createDatabasePool();
  try {
    const hash = await bcrypt.hash(parsed.data.password, 12);
    await createAuthService(pool).createInitialAdmin(parsed.data.email, hash);
    console.info("Initial administrator account created.");
  } catch (error) {
    console.error(
      `Could not create initial administrator${error.code ? ` (${error.code})` : ""}.`,
    );
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
