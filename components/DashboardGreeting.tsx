interface DashboardGreetingProps {
  greeting: string;
  username: string;
}

/**
 * Welcome card at the top of the dashboard.
 *
 * Usernames can be up to 40 characters with no spaces, so the heading uses
 * `overflow-wrap: anywhere` (`wrap-anywhere`) to break the name inside the
 * card on narrow phones instead of widening the page (#128). Names that fit
 * on a line are not affected.
 */
export default function DashboardGreeting({ greeting, username }: DashboardGreetingProps) {
  return (
    <div className="bg-gradient-to-r from-green-600/20 to-blue-600/20 border border-green-600/30 rounded-2xl p-8">
      <h1 className="text-4xl font-bold text-white wrap-anywhere">
        {greeting}, <span className="text-green-400">{username}</span>! 🎾
      </h1>
      <p className="text-gray-300 mt-2 text-lg">Let&apos;s make some memories on the court today</p>
    </div>
  );
}
