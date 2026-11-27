export default function NoAccess() {
  return (
    <main className="mx-auto max-w-md flex-1 p-8 pt-24">
      <h1 className="text-xl font-semibold">No access</h1>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">
        Your account is signed in, but it is not linked to an active employee
        with a portal role. Ask a portal admin to check that your verified work
        email matches the employee directory.
      </p>
    </main>
  );
}
