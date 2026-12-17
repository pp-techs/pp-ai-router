import { toast as sonner } from "sonner";

/** App-wide notifications; module-level so non-React code (the query client) can raise them too. */
export const toast = {
  success: (message: string) => sonner.success(message, { duration: 4000 }),
  error: (message: string) => sonner.error(message, { duration: 8000 }),
};
