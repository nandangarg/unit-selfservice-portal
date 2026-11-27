import { ROLES } from "@/db/schema";

export { ROLES };
export type Role = (typeof ROLES)[number];

/** Resolved server-side from the verified email. Never built from client input. */
export type Session = {
  readonly employeeId: string;
  readonly role: Role;
  readonly name: string;
};

/** Thrown for authorization/validation failures; message is safe to show. */
export class DataError extends Error {
  constructor(
    message: string,
    readonly code: "forbidden" | "invalid" | "not_found",
  ) {
    super(message);
  }
}
