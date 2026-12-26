import type { z } from "zod";

export interface Form<Shape extends z.ZodType> {
  /** 무엇을 어떻게 적을지예요. */
  instructions: string;
  /** 읽을 글이에요. */
  text: string;
  shape: Shape;
}

/**
 * 통화가 끝난 뒤 받아 적은 글을 읽고 정해진 칸을 채워요. 통화 중에 답하는 Brain과 달리 서두를 필요가 없고
 * 모양이 맞아야 해요.
 */
export interface Clerk {
  fill<Shape extends z.ZodType>(form: Form<Shape>): Promise<z.infer<Shape>>;
}
