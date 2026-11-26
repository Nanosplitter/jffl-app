import unittest

from discord_bot.onboarding import (
    can_enable,
    default_channel_ids,
    everyone_permissions,
    is_public_channel,
    merge_prompts,
)
from discord_bot.teams import QUESTION, role_names


GUILD = "1"
VIEW = 1 << 10
SEND = 1 << 11


def channel(channel_id, channel_type=0, deny=0, allow=0):
    overwrite = []
    if deny or allow:
        overwrite = [{"id": GUILD, "type": 0, "deny": str(deny), "allow": str(allow)}]
    return {"id": channel_id, "type": channel_type, "permission_overwrites": overwrite}


class OnboardingTests(unittest.TestCase):
    def test_role_names_are_unique_and_fit_an_answer(self):
        names = role_names()
        self.assertEqual(len(names), 30)
        self.assertEqual(len(set(names)), 30)
        self.assertIn("RonniColin (The Sonic Screwdrivers)", names)
        self.assertTrue(all(len(name) <= 50 for name in names))

    def test_private_channel_is_excluded_and_public_ones_are_kept(self):
        hidden = channel("hidden", deny=VIEW)
        shown = channel("shown")
        self.assertFalse(is_public_channel(hidden, VIEW | SEND, GUILD))
        self.assertTrue(is_public_channel(shown, VIEW | SEND, GUILD))
        self.assertFalse(is_public_channel(channel("category", 4), VIEW | SEND, GUILD))
        ids = default_channel_ids([hidden, shown, channel("thread", 11)], ["shown"], VIEW | SEND, GUILD)
        self.assertEqual(ids, ["shown"])

    def test_send_deny_blocks_enabling_until_five_channels_allow_it(self):
        open_channels = [channel(str(i)) for i in range(7)]
        muted = [channel(str(i), deny=SEND) for i in range(7)]
        self.assertTrue(can_enable(open_channels, [c["id"] for c in open_channels], VIEW | SEND, GUILD))
        self.assertFalse(can_enable(muted, [c["id"] for c in muted], VIEW | SEND, GUILD))

    def test_overwrite_allow_restores_a_denied_base_permission(self):
        shown = channel("shown", allow=VIEW)
        self.assertTrue(everyone_permissions(0, shown, GUILD) & VIEW)

    def test_team_question_assigns_each_role_and_keeps_other_questions(self):
        names = role_names()
        prompts = merge_prompts(
            [{
                "id": "9",
                "type": 0,
                "title": "What league are you in?",
                "single_select": True,
                "required": True,
                "in_onboarding": True,
                "options": [{
                    "id": "8",
                    "title": "Premier League",
                    "role_ids": ["3"],
                    "channel_ids": [],
                    "emoji": {"id": None, "name": "🏈", "animated": False},
                }],
            }],
            {name: str(index) for index, name in enumerate(names)},
        )
        self.assertEqual([prompt["title"] for prompt in prompts], ["What league are you in?", QUESTION])
        league = prompts[0]["options"][0]
        self.assertEqual(league["emoji_name"], "🏈")
        self.assertNotIn("emoji", league)
        team = prompts[1]
        self.assertEqual(team["type"], 1)
        self.assertTrue(team["single_select"] and team["required"] and team["in_onboarding"])
        self.assertEqual([option["title"] for option in team["options"]], sorted(names, key=str.casefold))
        assigned = {option["title"]: option["role_ids"][0] for option in team["options"]}
        self.assertEqual(assigned["RonniColin (The Sonic Screwdrivers)"], str(names.index("RonniColin (The Sonic Screwdrivers)")))

    def test_running_again_keeps_the_same_question_and_answer_ids(self):
        name = "RonniColin (The Sonic Screwdrivers)"
        prompts = merge_prompts(
            [{
                "id": "42",
                "type": 1,
                "title": QUESTION,
                "single_select": True,
                "required": True,
                "in_onboarding": True,
                "options": [{"id": "77", "title": name, "role_ids": ["1"], "channel_ids": ["9"]}],
            }],
            {role: "1" for role in role_names()},
        )
        self.assertEqual(len(prompts), 1)
        self.assertEqual(prompts[0]["id"], "42")
        kept = next(option for option in prompts[0]["options"] if option["title"] == name)
        self.assertEqual(kept["id"], "77")
        self.assertEqual(kept["role_ids"], ["1"])
        self.assertEqual(kept["channel_ids"], ["9"])


if __name__ == "__main__":
    unittest.main()
