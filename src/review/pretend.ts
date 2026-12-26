import type { z } from "zod";
import type { Clerk, Form } from "./clerk.ts";

/** 모델 대신 정해 둔 답을 적어요. 어느 칸이 있는지 보고 어떤 서류인지 알아내요. */
export class PretendClerk implements Clerk {
  readonly forms: Form<z.ZodType>[] = [];
  private readonly answers: Record<string, unknown>[];

  constructor(...answers: Record<string, unknown>[]) {
    this.answers = answers;
  }

  async fill<Shape extends z.ZodType>(form: Form<Shape>): Promise<z.infer<Shape>> {
    this.forms.push(form);
    const answer = this.answers.find((one) => form.shape.safeParse(one).success);
    if (!answer) throw new Error("이 서류에 맞는 답을 정해 두지 않았어요.");
    return form.shape.parse(answer);
  }
}
