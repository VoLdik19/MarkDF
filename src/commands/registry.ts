export interface Command {
  id: string;
  title: string;
  category?: string;
  /** e.g. "Ctrl+Shift+P". Matched by the KeyBinder. */
  keybinding?: string;
  /** Keep working when focus is in a text field (default true). */
  inEditable?: boolean;
  /** Hide from the command palette (shortcut-only commands). */
  hidden?: boolean;
  enabled?: () => boolean;
  run: () => void | Promise<void>;
}

type Provider = () => Command[];

/** Holds static commands plus dynamic providers (e.g. the active viewer's commands). */
export class CommandRegistry {
  private commands = new Map<string, Command>();
  private providers: Provider[] = [];

  register(...cmds: Command[]): void {
    for (const c of cmds) this.commands.set(c.id, c);
  }

  addProvider(provider: Provider): void {
    this.providers.push(provider);
  }

  all(): Command[] {
    const dynamic = this.providers.flatMap((p) => p());
    const byId = new Map(this.commands);
    for (const c of dynamic) byId.set(c.id, c);
    return [...byId.values()];
  }

  get(id: string): Command | undefined {
    return this.all().find((c) => c.id === id);
  }

  async execute(id: string): Promise<void> {
    const cmd = this.get(id);
    if (!cmd || (cmd.enabled && !cmd.enabled())) return;
    await cmd.run();
  }
}
