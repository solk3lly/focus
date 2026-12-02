from secrets import choice
from string import ascii_lowercase, ascii_uppercase, digits


def generate_upload_code() -> str:
    character_groups = (ascii_lowercase, ascii_uppercase, digits)
    alphabet = "".join(character_groups)
    while True:
        code = "".join(choice(alphabet) for _ in range(16))
        characters = set(code)
        if all(characters.intersection(group) for group in character_groups):
            return code


if __name__ == "__main__":
    print(generate_upload_code())
