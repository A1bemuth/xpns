import "@fontsource/manrope/400.css";
import "@fontsource/manrope/500.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import { createRoot } from "react-dom/client";
import App from "../../src/App";
import { createDemoRuntime } from "../../src/demo/createDemoRuntime";
import "../../src/styles.css";
createRoot(document.getElementById("root")!).render(<App createRuntime={createDemoRuntime} />);
