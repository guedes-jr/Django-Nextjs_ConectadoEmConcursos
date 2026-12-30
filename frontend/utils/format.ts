export const formatBRL = (value: number) =>
  new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);

/** "2027-01-19" vira "19/01/2027", sem depender do fuso de quem renderiza. */
export const formatDay = (value: string) => value.split("-").reverse().join("/");
