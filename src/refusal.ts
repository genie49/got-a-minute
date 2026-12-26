/** 부탁받은 일을 할 수 없는 이유와, 대신 할 수 있는 일이에요. 호스트에게 그대로 전해 줘요. */
export class Refusal extends Error {
  readonly instead: string;

  constructor(because: string, instead: string) {
    super(because);
    this.name = "Refusal";
    this.instead = instead;
  }
}
