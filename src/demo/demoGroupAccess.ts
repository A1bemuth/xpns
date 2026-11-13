import type { LocalBudgetRepository } from "../data/localBudgetRepository";
import { InvalidCodeError, type GroupAccess } from "../repository";

/** This code check is a prototype interaction, never an authorization mechanism. */
export class DemoGroupAccess implements GroupAccess {
  constructor(private repository: LocalBudgetRepository) {}

  create(_invitationCode: string) { return this.enter(); }

  async enter(code?: string) {
    if (code !== undefined) {
      await new Promise((resolve) => setTimeout(resolve, 650));
      const current = await this.repository.read();
      if (code.trim().toUpperCase().replace(/\s/g, "") !== current.code)
        throw new InvalidCodeError();
    }
    return this.repository.setSession(true);
  }

  leave() {
    return this.repository.setSession(false);
  }

  rotateCode() {
    return this.repository.changeCode(
      `XPNS-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
    );
  }

  async endOtherSessions() {
    // There are no remote sessions in the demo.
  }
}
