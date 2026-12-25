import numpy as np

from app.services.embedding_service import BATCH_SIZE, embed_text, embed_texts


def test_vectors_have_the_column_size_and_unit_length():
    vector = np.array(embed_text("hello"))
    assert vector.shape == (384,)
    assert abs(np.linalg.norm(vector) - 1) < 1e-5


def test_question_is_closest_to_the_passage_that_answers_it():
    passages = [
        "The invoice is due within thirty days of receipt.",
        "Plants turn light into chemical energy.",
    ]
    question = np.array(embed_text("When do I have to pay?"))
    scores = np.array(embed_texts(passages)) @ question
    assert scores.argmax() == 0


def test_more_texts_than_one_batch():
    assert len(embed_texts(["text"] * (BATCH_SIZE + 1))) == BATCH_SIZE + 1


def test_no_texts():
    assert embed_texts([]) == []
