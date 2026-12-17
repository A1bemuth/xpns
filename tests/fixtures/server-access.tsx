/** Browser-only fixture: real access adapter, expenses intentionally disconnected. */
import { createRoot } from "react-dom/client";
import App from "../../src/App";
import { ServerGroupAccess } from "../../src/server/serverGroupAccess";
import "../../src/styles.css";

createRoot(document.getElementById("root")!).render(
  <App createRuntime={async () => {
    const access = new ServerGroupAccess();
    const snapshot = await access.restore();
    return {
      mode: "server",
      capabilities: { rotateCode: false, endOtherSessions: false },
      access,
      snapshot,
      repository: {
        read: async () => snapshot,
        subscribe: () => () => {},
        save: async () => { throw new Error("Expenses are outside this fixture"); },
        importExpenses: async () => { throw new Error("Expenses are outside this fixture"); },
        remove: async () => { throw new Error("Expenses are outside this fixture"); },
      },
    };
  }} />,
);
