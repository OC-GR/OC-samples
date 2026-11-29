import { createRoot } from "react-dom/client";
import { AgentUiSurface } from "@aap/chat-ui";

export function mountSurface(node, props) {
  const root = createRoot(node);
  root.render(<AgentUiSurface {...props} />);
  return () => root.unmount();
}
