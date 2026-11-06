import { NestFactory } from '@nestjs/core';
import { IsEmail, IsNotEmpty, IsString, validate } from 'class-validator';
import { AppModule } from '../app.module';
import { IsValidPassword } from '../auth/password';
import { UsersService } from '../users/users.service';

class SeedAdminInput {
  @IsString()
  @IsNotEmpty()
  name = process.env.ADMIN_NAME ?? 'Administrator';

  @IsEmail()
  email = process.env.ADMIN_EMAIL as string;

  @IsValidPassword()
  password = process.env.ADMIN_PASSWORD as string;
}

/** ACC-18: run with `npm run seed:admin` using the ADMIN_* values in .env. */
async function seedAdmin(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  try {
    const input = new SeedAdminInput();
    const errors = await validate(input);
    if (errors.length > 0) {
      const fields = errors.map((error) => error.property).join(', ');
      throw new Error(`Invalid or missing admin settings: ${fields}`);
    }

    const result = await app.get(UsersService).seedAdmin(input);
    console.log(
      result === 'created'
        ? `Admin account created: ${input.email}`
        : `Admin account already exists: ${input.email}`,
    );
  } finally {
    await app.close();
  }
}

seedAdmin().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
