import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationsProvider, useNotificationsState } from "@/components/ifag/notifications-context";
import * as resource from "@/lib/notifications-resource";

function Probe() {
  const { unread, adjustUnread, refreshUnread } = useNotificationsState();
  return (
    <div>
      <span data-testid="unread">{unread === null ? "null" : unread}</span>
      <button onClick={() => adjustUnread(-1)}>lu</button>
      <button onClick={() => void refreshUnread()}>actualiser</button>
    </div>
  );
}
const setup = () => render(<NotificationsProvider><Probe /></NotificationsProvider>);
afterEach(() => vi.restoreAllMocks());

describe("compteur de notifications non lues", () => {
  it("charge le compteur au montage", async () => {
    const spy = vi.spyOn(resource, "fetchUnreadCount").mockResolvedValue(4);
    setup();
    expect(screen.getByTestId("unread").textContent).toBe("null");
    await waitFor(() => expect(screen.getByTestId("unread").textContent).toBe("4"));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("garde null si le premier chargement echoue", async () => {
    const spy = vi.spyOn(resource, "fetchUnreadCount").mockRejectedValue(new Error("reseau"));
    setup();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(screen.getByTestId("unread").textContent).toBe("null");
  });

  it("actualise au retour sur l'onglet et au focus, mais pas quand l'onglet est masque", async () => {
    const spy = vi.spyOn(resource, "fetchUnreadCount").mockResolvedValueOnce(1).mockResolvedValue(7);
    setup();
    await waitFor(() => expect(screen.getByTestId("unread").textContent).toBe("1"));
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(screen.getByTestId("unread").textContent).toBe("7"));
    const calls = spy.mock.calls.length;
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(spy.mock.calls.length).toBe(calls);
  });

  it("prend en compte les mutations (ajustement) et l'actualisation explicite", async () => {
    vi.spyOn(resource, "fetchUnreadCount").mockResolvedValueOnce(3).mockResolvedValue(9);
    setup();
    await waitFor(() => expect(screen.getByTestId("unread").textContent).toBe("3"));
    act(() => screen.getByText("lu").click());
    expect(screen.getByTestId("unread").textContent).toBe("2");
    act(() => screen.getByText("actualiser").click());
    await waitFor(() => expect(screen.getByTestId("unread").textContent).toBe("9"));
  });

  it("ne met pas a jour l'etat apres le demontage", async () => {
    let resolve: (n: number) => void = () => {};
    vi.spyOn(resource, "fetchUnreadCount").mockReturnValue(new Promise<number>((r) => (resolve = r)));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { unmount } = setup();
    unmount();
    await act(async () => resolve(5));
    expect(errors).not.toHaveBeenCalled();
  });
});
