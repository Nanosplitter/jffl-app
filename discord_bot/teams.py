"""2026 managers and ESPN team names, in league order.

Names match the Week 3 snapshot used by the site. The role people can ping is
``Manager (Team)``.
"""

TEAMS = (
    ("premier", "Jason", "Hot Machete"),
    ("premier", "Donna", "Hockeytown"),
    ("premier", "Brendan", "Glass City Stone Throwers"),
    ("premier", "Jeff", "Trenton Tryhards"),
    ("premier", "Wayne", "Midland Mediocrity"),
    ("premier", "Ryan", "Ryan's Rowdy Team"),
    ("premier", "Paula", "Millennium Falcons"),
    ("premier", "Brandi", "BMidd"),
    ("premier", "Chris", "DC Destroyers"),
    ("premier", "Allison", "Allison's Astounding Team"),
    ("championship", "SeanT", "Toad Liquors"),
    ("championship", "Randall", "Perrysburg Phantoms"),
    ("championship", "Patrick", "EZ PZ"),
    ("championship", "SeanH", "Yo Yo's"),
    ("championship", "Jasmin", "Jasmin's Team"),
    ("championship", "Michael", "Rosholt Hunterz"),
    ("championship", "Brad", "Brad's Brilliant Team"),
    ("championship", "Josh", "Joshua's Scary Team"),
    ("championship", "Tom", "Bicentennial Bandits"),
    ("championship", "Becky", "Rebecca's Team"),
    ("league-one", "RonniColin", "The Sonic Screwdrivers"),
    ("league-one", "Joe", "Tastes Like Chicken"),
    ("league-one", "Gabriel", "gabriel's Great Team"),
    ("league-one", "Al", "Zealand Alps New Yutes"),
    ("league-one", "Reggie", "FloRunning"),
    ("league-one", "JoshuaS", "Jimmys Johns"),
    ("league-one", "J-Seitz", "jason's Finest Team"),
    ("league-one", "Wolfe", "Roseville Berserkers"),
    ("league-one", "Richie", "Team Reyes"),
    ("league-one", "Sophia", "Lavender Dragons"),
)

QUESTION = "What team are you on?"


def role_name(manager, team):
    return f"{manager} ({team})"


def role_names():
    return tuple(role_name(manager, team) for _league, manager, team in TEAMS)
