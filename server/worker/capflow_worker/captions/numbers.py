import math


def js_round(value):
    """Round half up like JavaScript's Math.round (Python's round() rounds half to even).
    Keeps this renderer's numbers identical to server/shared."""
    return math.floor(value + 0.5)
