/**
 * How every query client of the app treats a command (a mutation).
 *
 * By default React Query PAUSES a mutation while it believes the device is
 * offline and runs it when the network returns, so a light tapped in a lift
 * turns on minutes later. A command belongs to the moment it was given: it is
 * attempted at once, once, and a failure is reported to the person.
 */
export const COMMAND_MUTATION_DEFAULTS = { networkMode: 'always', retry: false } as const
