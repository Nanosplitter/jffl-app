import tempfile
import unittest
from pathlib import Path

from discord_bot.talk import (
    COOLDOWN, DAILY_SERVER_LIMIT, DAILY_USER_LIMIT, MAX_TURNS, THREAD_FULL, TOO_LONG,
    Limits, ThreadStore, attach_links, card_urls, follow_button, follow_question, lead, mentions_bot, pack_messages, question_text, reply_parts, route, thread_name,
)


class TalkTests(unittest.TestCase):
    def test_a_mention_is_the_question_and_a_bare_mention_is_empty(self):
        content = "<@123> what is the highest score in a week ever?"
        self.assertTrue(mentions_bot(content, 123))
        self.assertFalse(mentions_bot("JAI what is the highest score?", 123))
        self.assertEqual(question_text(content), "what is the highest score in a week ever?")
        self.assertEqual(question_text("<@!123>"), "")
        self.assertEqual(route(False, False, True, "what is the highest score?"), "new")
        self.assertEqual(route(False, False, True, ""), "empty")
        self.assertEqual(route(False, False, False, "what is the highest score?"), "ignore")

    def test_a_known_thread_is_a_follow_up_and_another_thread_is_not(self):
        self.assertEqual(route(True, True, False, "who is second?"), "follow")
        self.assertEqual(route(True, True, False, ""), "empty")
        self.assertEqual(route(True, False, False, "who is second?"), "ignore")
        self.assertEqual(route(True, False, True, "a new question"), "new")

    def test_replies_are_the_answer_and_fit_discord(self):
        parts = reply_parts({
            "answer": "Jeff has the most.",
            "cards": [{"facts": "Premier League after week 2: 1. Jason 2-0", "url": "https://example.test/league/premier"}],
            "followUps": ["Who is second?"],
        })
        messages = attach_links(pack_messages(parts), card_urls({
            "cards": [{"facts": "Premier League after week 2: 1. Jason 2-0", "url": "https://example.test/league/premier"}],
        }))
        self.assertTrue(all(len(message) <= 2000 for message in messages))
        self.assertIn("Jeff has the most.", messages[0])
        self.assertIn("https://example.test/league/premier", messages[0])
        self.assertNotIn("Jason 2-0", messages[0])
        self.assertNotIn("Follow-ups", "\n".join(messages))
        self.assertNotIn("Who is second?", "\n".join(messages))
        long = attach_links(["A" * 1980], ["https://example.test/a", "https://example.test/b"])
        self.assertTrue(all(len(message) <= 2000 for message in long))
        self.assertIn("https://example.test/a", long[0])
        self.assertIn("https://example.test/b", long[0])
        self.assertTrue(long[1].startswith("A"))
        huge = pack_messages([f"Chart: https://example.test/{'a' * 3000}"])
        self.assertEqual(huge, ["The chart is too large to link here. The answer above still stands."])

    def test_live_sources_follow_the_answer(self):
        parts = reply_parts({
            "answer": "Arsenal are first.",
            "webSources": [
                {"title": "Premier League", "url": "https://example.test/premier"},
                {"title": "Bad", "url": "javascript:alert(1)"},
                {"title": "Premier [League]", "url": "https://example.test/premier"},
            ],
        })
        self.assertEqual(parts[0], "Arsenal are first.")
        self.assertIn("[Premier League](https://example.test/premier)", parts[1])
        self.assertNotIn("javascript", parts[1])
        self.assertEqual(parts[1].count("https://example.test/premier"), 1)
        self.assertEqual(reply_parts({"answer": "Just the archive."}), ["Just the archive."])

    def test_a_follow_up_button_keeps_the_question(self):
        label, custom_id = follow_button("Who is second?")
        self.assertEqual(label, "Who is second?")
        self.assertEqual(follow_question(custom_id), "Who is second?")
        self.assertIsNone(follow_button("   "))
        long = follow_button("Q" * 200)
        self.assertIsNotNone(long)
        assert long is not None
        self.assertLessEqual(len(long[0]), 80)
        self.assertLessEqual(len(long[1]), 100)
        self.assertTrue(long[1].startswith("jai:fu:"))
        headed = lead("Who is second?", ["Jeff is second."])
        self.assertEqual(headed, ["**Who is second?**\n\nJeff is second."])

    def test_limits_pause_a_burst_and_stop_at_the_daily_caps(self):
        limits = Limits()
        now = 1_700_000_000.0
        self.assertIsNone(limits.reject("colin", now, "who won?", 0))
        limits.mark("colin", now)
        self.assertEqual(limits.reject("colin", now + 1, "who won?", 0), COOLDOWN)
        self.assertIsNone(limits.reject("colin", now + 3, "who won?", 0))
        self.assertEqual(limits.reject("colin", now + 3, "x" * 501, 0), TOO_LONG)
        self.assertEqual(limits.reject("colin", now + 3, "who won?", MAX_TURNS), THREAD_FULL)
        for index in range(DAILY_USER_LIMIT - 1):
            limits.mark("colin", now + 10 + index)
        self.assertEqual(limits.reject("colin", now + 100, "who won?", 0), "You have asked a lot of questions today. Please come back tomorrow.")
        other = Limits()
        for index in range(DAILY_SERVER_LIMIT):
            other.mark(f"user-{index}", now + index)
        self.assertEqual(other.reject("someone-else", now + 1000, "who won?", 0), "JAI has answered a lot of questions today. Please come back tomorrow.")

    def test_a_thread_remembers_its_history(self):
        with tempfile.TemporaryDirectory() as folder:
            store = ThreadStore(Path(folder) / "threads.json")
            store.save("42", {"contents": [{"role": "user", "parts": [{"text": "hi"}]}], "sources": [{"id": "ds1", "source": {"tool": "records", "args": {}}}], "turns": 1})
            again = ThreadStore(Path(folder) / "threads.json")
            self.assertTrue(again.known("42"))
            self.assertFalse(again.known("7"))
            self.assertEqual(again.get("42")["turns"], 1)
            self.assertEqual(again.get("42")["sources"][0]["id"], "ds1")
            self.assertEqual(again.get("missing")["turns"], 0)

    def test_thread_names_stay_within_discord(self):
        self.assertEqual(thread_name("  highest   score  "), "highest score")
        self.assertEqual(len(thread_name("a" * 180)), 100)
        self.assertEqual(thread_name("   "), "JAI")


if __name__ == "__main__":
    unittest.main()
