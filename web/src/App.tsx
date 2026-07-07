import { Chat } from "./chat/Chat";

// No auth (see README's "No auth (by design)" section): there is no sign-in
// step and no token to fetch — client.ts already omits the Authorization
// header when the token is null.
export default function App() {
  return <Chat getToken={() => null} />;
}
