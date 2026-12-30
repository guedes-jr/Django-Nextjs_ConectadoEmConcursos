const plain = (option = "") => option.replace(/<[^>]*>|&nbsp;/g, " ").trim().toLowerCase();

export const TRUE_FALSE = ["Certo", "Errado"];
export const isTrueFalse = (options: string[]) => options.length === 2 && plain(options[0]) === "certo" && plain(options[1]) === "errado";

/** "a)", "b)"… or C and E, as the exam itself prints true-or-false items. */
export function optionLabel(options: string[], index: number) {
  return isTrueFalse(options) ? "CE"[index] : `${String.fromCharCode(97 + index)})`;
}
